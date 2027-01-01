import { type Artifact, type ArtifactFile, ArtifactId, contentFilePath, contentLinkPath } from "@artiflow/contract"
import { useAtomValue } from "@effect/atom-react"
import { useParams } from "@tanstack/react-router"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Download, ExternalLink, File, FileText, Image, type LucideIcon, Music, Video } from "lucide-react"
import { useEffect, useState } from "react"
import { Api } from "../api.ts"
import { Button, ButtonLink, CopyButton, FullPageNotice, HomeLink, Notice } from "../components.tsx"
import { formatCount, formatDate, formatSize } from "../format.ts"

type PreviewKind = "page" | "pdf" | "image" | "video" | "audio"

const previewKind = (contentType: string): PreviewKind | undefined => {
  const type = contentType.split(";")[0] ?? ""
  if (type === "text/html" || type === "text/plain") return "page"
  if (type === "application/pdf") return "pdf"
  const group = type.split("/")[0]
  return group === "image" || group === "video" || group === "audio" ? group : undefined
}

const KIND_ICONS: Record<PreviewKind, LucideIcon> = {
  page: FileText,
  pdf: FileText,
  image: Image,
  video: Video,
  audio: Music,
}

function Preview({ artifact, file }: { readonly artifact: Artifact; readonly file: ArtifactFile }) {
  // The revision this page describes, because a newer one can have other files by now.
  const url = contentFilePath(artifact.id, file.path, artifact.revision)
  const [failed, setFailed] = useState(false)
  const onError = () => setFailed(true)
  // The browser only says that a download failed, so this finds out whether the file is still there.
  const checkDownload = () =>
    void fetch(url, { method: "HEAD" }).then(
      (response) => response.ok || onError(),
      () => onError(),
    )
  const download = (
    <ButtonLink
      href={url}
      download={file.path.split("/").at(-1)}
      aria-label={`Download ${file.path}`}
      onClick={checkDownload}
    >
      <Download className="size-3.5" aria-hidden="true" />
      Download
    </ButtonLink>
  )
  // A removed revision explains itself in a frame, but not where a picture or a video should be.
  if (failed) {
    return (
      <Notice title="This file could not be loaded">
        <p className="mb-5">
          The owner may have removed it after you opened this page, and then reloading shows the latest revision. It can
          also be a format that your browser does not support.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => location.reload()}>Reload the page</Button>
          {download}
        </div>
      </Notice>
    )
  }
  switch (previewKind(file.contentType)) {
    case "page":
      return (
        <iframe
          title={artifact.title}
          src={url}
          // The server sends the same sandbox. Repeating it here keeps the page isolated even if that header is lost.
          sandbox="allow-downloads allow-forms allow-modals allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-presentation allow-scripts"
          allow="fullscreen"
          className="size-full flex-1 border-0 bg-white"
        />
      )
    case "pdf":
      // oxlint-disable-next-line react/iframe-missing-sandbox -- browsers refuse to show a PDF in a sandbox, and it has no scripts here
      return <iframe title={artifact.title} src={url} className="size-full flex-1 border-0" />
    case "image":
      return (
        <div className="flex flex-1 items-center justify-center p-4">
          <img src={url} alt={artifact.title} onError={onError} className="max-h-full max-w-full" />
        </div>
      )
    case "video":
      return (
        <div className="flex flex-1 items-center justify-center p-4">
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- an artifact has no separate captions to offer */}
          <video src={url} controls onError={onError} className="max-h-[80vh] max-w-full" />
        </div>
      )
    case "audio":
      return (
        <div className="flex flex-1 items-center justify-center p-4">
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- an artifact has no separate captions to offer */}
          <audio src={url} controls onError={onError} className="w-full max-w-lg" />
        </div>
      )
    case undefined:
      return (
        <Notice title="No preview for this file">
          <p className="mb-5 break-all">
            {file.path}, {formatSize(file.size)}
          </p>
          {download}
        </Notice>
      )
  }
}

function FileList(props: {
  readonly artifact: Artifact
  readonly selected: ArtifactFile | undefined
  readonly onSelect: (file: ArtifactFile) => void
}) {
  return (
    <nav aria-label="Files" className="flex flex-col max-md:border-b max-md:border-line md:w-72 md:shrink-0">
      <h2 className="flex justify-between px-4 pt-3 pb-1.5 font-mono text-xs text-muted">
        Files <span>{props.artifact.files.length}</span>
      </h2>
      <ul className="max-h-60 space-y-0.5 overflow-y-auto p-2 pt-0 md:max-h-none md:flex-1 md:basis-0">
        {props.artifact.files.map((file) => {
          const kind = previewKind(file.contentType)
          const Icon = kind === undefined ? File : KIND_ICONS[kind]
          return (
            <li key={file.path}>
              <button
                type="button"
                aria-current={file === props.selected}
                onClick={() => props.onSelect(file)}
                className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-muted transition-colors hover:text-ink aria-[current=true]:bg-raised aria-[current=true]:text-ink"
              >
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-all">{file.path}</span>
                <span className="mt-px shrink-0 font-mono text-xs text-muted">{formatSize(file.size)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function ArtifactView({ artifact }: { readonly artifact: Artifact }) {
  const entry = artifact.files.find((file) => file.path === artifact.entry)
  const [selected, setSelected] = useState(
    () => entry ?? artifact.files.find((file) => previewKind(file.contentType) !== undefined) ?? artifact.files[0],
  )
  useEffect(() => {
    document.title = artifact.title
    return () => {
      document.title = "Artiflow"
    }
  }, [artifact.title])
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <HomeLink />
        <span className="h-5 w-px bg-line-strong max-sm:hidden" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 max-sm:order-last max-sm:basis-full">
          <h1 className="max-w-full truncate text-sm font-medium" title={artifact.title}>
            {artifact.title}
          </h1>
          <p className="text-[13px] text-muted">
            {formatDate(artifact.createdAt)}, {formatCount(artifact.files.length, "file")}
          </p>
        </div>
        <div className="flex gap-2 max-sm:ml-auto">
          <CopyButton text={location.href}>Copy link</CopyButton>
          {entry !== undefined && (
            <ButtonLink href={contentLinkPath(artifact.id)} target="_blank" rel="noopener">
              <ExternalLink className="size-3.5" aria-hidden="true" />
              Open alone
            </ButtonLink>
          )}
        </div>
      </header>
      <div className="flex flex-1 flex-col md:flex-row">
        {entry === undefined && <FileList artifact={artifact} selected={selected} onSelect={setSelected} />}
        <main
          className={`flex min-w-0 flex-1 flex-col overflow-hidden border-line-strong bg-surface max-md:border-t md:mr-2 md:mb-2 md:rounded-lg md:border ${entry === undefined ? "" : "md:ml-2"}`}
        >
          {selected !== undefined && <Preview key={selected.path} artifact={artifact} file={selected} />}
        </main>
      </div>
    </div>
  )
}

const missing = (
  <FullPageNotice title="There is no artifact here">
    The link may be incomplete, or the owner deleted the artifact.
  </FullPageNotice>
)

function LoadArtifact({ id }: { readonly id: ArtifactId }) {
  const result = useAtomValue(Api.query("GetArtifact", { id }))
  return AsyncResult.builder(result)
    .onInitial(() => null)
    .onSuccess((artifact) => <ArtifactView artifact={artifact} />)
    .onErrorTag("ArtifactNotFound", () => missing)
    .orElse(() => <FullPageNotice title="Artiflow could not be reached">Reload the page to try again.</FullPageNotice>)
}

export function ArtifactPage() {
  const { id } = useParams({ from: "/a/$id" })
  const parsed = ArtifactId.makeOption(id)
  return Option.isNone(parsed) ? missing : <LoadArtifact id={parsed.value} />
}
