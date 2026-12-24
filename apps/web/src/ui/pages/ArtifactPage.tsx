import { type Artifact, type ArtifactFile, ArtifactId, contentFilePath, contentLinkPath } from "@artiflow/contract"
import { useAtomValue } from "@effect/atom-react"
import { useParams } from "@tanstack/react-router"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import { Api } from "../api.ts"
import { ButtonLink, CopyButton, HomeLink, Notice } from "../components.tsx"
import { formatCount, formatDate, formatSize } from "../format.ts"

type PreviewKind = "page" | "pdf" | "image" | "video" | "audio"

const previewKind = (contentType: string): PreviewKind | undefined => {
  const type = contentType.split(";")[0] ?? ""
  if (type === "text/html" || type === "text/plain") return "page"
  if (type === "application/pdf") return "pdf"
  const group = type.split("/")[0]
  return group === "image" || group === "video" || group === "audio" ? group : undefined
}

function Preview({ artifact, file }: { readonly artifact: Artifact; readonly file: ArtifactFile }) {
  const url = contentFilePath(artifact.id, file.path)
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
          <img src={url} alt={artifact.title} className="max-h-full max-w-full" />
        </div>
      )
    case "video":
      return (
        <div className="flex flex-1 items-center justify-center p-4">
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- an artifact has no separate captions to offer */}
          <video src={url} controls className="max-h-[80vh] max-w-full" />
        </div>
      )
    case "audio":
      return (
        <div className="flex flex-1 items-center justify-center p-4">
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- an artifact has no separate captions to offer */}
          <audio src={url} controls className="w-full max-w-lg" />
        </div>
      )
    case undefined:
      return (
        <Notice title="No preview for this file">
          <a href={url} download={file.path.split("/").at(-1)} className="text-ink underline">
            Download {file.path} ({formatSize(file.size)})
          </a>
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
    <nav aria-label="Files" className="border-line max-md:border-b md:w-72 md:border-r">
      <ul className="max-h-60 overflow-y-auto p-2 md:max-h-none">
        {props.artifact.files.map((file) => (
          <li key={file.path}>
            <button
              type="button"
              aria-current={file === props.selected}
              onClick={() => props.onSelect(file)}
              className="flex w-full justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-tint aria-[current=true]:bg-tint"
            >
              <span className="break-all">{file.path}</span>
              <span className="shrink-0 text-muted">{formatSize(file.size)}</span>
            </button>
          </li>
        ))}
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
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2.5">
        <HomeLink />
        <div className="min-w-0 flex-1 basis-52">
          <h1 className="truncate font-medium" title={artifact.title}>
            {artifact.title}
          </h1>
          <p className="text-sm text-muted">
            {formatDate(artifact.createdAt)}, {formatCount(artifact.files.length, "file")}
          </p>
        </div>
        <div className="flex gap-2">
          <CopyButton text={location.href}>Copy link</CopyButton>
          {entry !== undefined && (
            <ButtonLink href={contentLinkPath(artifact.id)} target="_blank" rel="noopener">
              Open alone
            </ButtonLink>
          )}
        </div>
      </header>
      <div className="flex flex-1 flex-col md:flex-row">
        {entry === undefined && <FileList artifact={artifact} selected={selected} onSelect={setSelected} />}
        <main className="flex min-w-0 flex-1 flex-col">
          {selected !== undefined && <Preview key={selected.path} artifact={artifact} file={selected} />}
        </main>
      </div>
    </div>
  )
}

const missing = (
  <Notice title="There is no artifact here">The link may be incomplete, or the owner deleted the artifact.</Notice>
)

function LoadArtifact({ id }: { readonly id: ArtifactId }) {
  const result = useAtomValue(Api.query("GetArtifact", { id }))
  return AsyncResult.builder(result)
    .onInitial(() => null)
    .onSuccess((artifact) => <ArtifactView artifact={artifact} />)
    .onErrorTag("ArtifactNotFound", () => missing)
    .orElse(() => <Notice title="Artiflow could not be reached">Reload the page to try again.</Notice>)
}

export function ArtifactPage() {
  const { id } = useParams({ from: "/a/$id" })
  const parsed = ArtifactId.makeOption(id)
  return Option.isNone(parsed) ? missing : <LoadArtifact id={parsed.value} />
}
