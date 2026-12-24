import { type ArtifactFilter, artifactLinkPath, type ArtifactSummary } from "@artiflow/contract"
import { useAtom } from "@effect/atom-react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { Folder, BookMarked, GitBranch, type LucideIcon, Search, Trash2, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { artifactsAtom, deleteArtifactAtom, deleteArtifactKeys } from "../api.ts"
import {
  Button,
  columnHeadingClass,
  Commands,
  ConfirmDialog,
  CopyIconButton,
  ErrorText,
  IconButton,
  inputClass,
  LoadingRows,
  Notice,
  PageHeader,
} from "../components.tsx"
import { useNow } from "../useNow.ts"
import { formatAge, formatCount, formatDateTime, formatSize } from "../format.ts"

const FILTER_NAMES = { tag: "Tag", repository: "Repository", branch: "Branch", directory: "Folder" } as const
type FilterName = keyof typeof FILTER_NAMES
const FILTERS = ["tag", "repository", "branch", "directory"] as const satisfies ReadonlyArray<FilterName>

const SOURCES = [
  ["repository", BookMarked],
  ["branch", GitBranch],
  ["directory", Folder],
] as const satisfies ReadonlyArray<readonly [FilterName, LucideIcon]>

function FilterLink({ name, value }: { readonly name: FilterName; readonly value: string }) {
  return (
    <Link
      to="/"
      search={(previous) => ({ ...previous, [name]: value })}
      title={`Show only this ${FILTER_NAMES[name].toLowerCase()}`}
      className={`relative z-10 min-w-0 transition-colors ${
        name === "tag"
          ? "rounded border border-line-strong px-1.5 text-xs leading-5 break-all text-muted hover:border-transparent hover:bg-tint hover:text-on-tint"
          : "truncate hover:text-ink hover:underline"
      }`}
    >
      {value}
    </Link>
  )
}

function SearchBox({ value }: { readonly value: string }) {
  const navigate = useNavigate({ from: "/" })
  const [text, setText] = useState(value)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const applied = useRef(value)
  useEffect(() => {
    // The address changed for another reason than typing here, such as a link or the Back button, so follow it.
    if (value === applied.current) return
    applied.current = value
    clearTimeout(timer.current)
    setText(value)
  }, [value])
  useEffect(() => () => clearTimeout(timer.current), [])
  const change = (next: string) => {
    setText(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      applied.current = next
      void navigate({
        search: ({ search: _, ...others }: ArtifactFilter) => (next === "" ? others : { ...others, search: next }),
        replace: true,
      })
    }, 250)
  }
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted" aria-hidden="true" />
      <input
        type="search"
        aria-label="Search titles"
        placeholder="Search titles"
        maxLength={100}
        value={text}
        onChange={(event) => change(event.target.value)}
        className={`${inputClass} pl-9`}
      />
    </div>
  )
}

const columnsClass = "grid gap-x-6 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_4.5rem_6.5rem_4.5rem]"

function ArtifactRow({
  artifact,
  now,
  onDelete,
}: {
  readonly artifact: ArtifactSummary
  readonly now: number
  readonly onDelete: () => void
}) {
  return (
    <li
      className={`${columnsClass} relative gap-y-2 py-4 transition-colors before:absolute before:-inset-x-4 before:inset-y-0 before:-z-10 before:transition-colors hover:before:bg-raised/60 @max-4xl:pr-20`}
    >
      <div className="min-w-0">
        {/* The link covers the row, so that a click anywhere on it opens the artifact. */}
        <Link
          to="/a/$id"
          params={{ id: artifact.id }}
          className="text-[15px] leading-5 font-medium tracking-[-0.005em] break-words after:absolute after:-inset-x-4 after:inset-y-0"
        >
          {artifact.title}
        </Link>
        {artifact.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {artifact.tags.map((tag) => (
              <FilterLink key={tag} name="tag" value={tag} />
            ))}
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap content-start gap-x-4 gap-y-1 text-[13px] leading-5 text-muted empty:hidden @4xl:empty:block">
        {SOURCES.map(([name, Icon]) => {
          const value = artifact.source[name]
          return (
            value !== undefined && (
              <span
                key={name}
                className={`flex max-w-full items-center gap-2 ${name === "repository" ? "@4xl:basis-full" : ""}`}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <FilterLink name={name} value={value} />
              </span>
            )
          )
        })}
      </div>
      <div className="contents text-[13px] leading-5 text-muted @max-4xl:flex @max-4xl:gap-3">
        <p>
          <span className="font-mono text-xs leading-5 text-ink">{formatSize(artifact.totalSize)}</span>
          <span className="@4xl:block @max-4xl:ml-3">{formatCount(artifact.fileCount, "file")}</span>
        </p>
        <time
          dateTime={new Date(artifact.createdAt).toISOString()}
          title={formatDateTime(artifact.createdAt)}
          className="relative z-10 self-start justify-self-start"
        >
          {formatAge(artifact.createdAt, now)}
        </time>
      </div>
      <div className="z-10 flex justify-end self-start @max-4xl:absolute @max-4xl:top-2 @max-4xl:right-0 @4xl:-my-1.5">
        <CopyIconButton text={`${location.origin}${artifactLinkPath(artifact.id)}`} name="Copy link" />
        <IconButton kind="danger" name={`Delete ${artifact.title}`} onClick={onDelete}>
          <Trash2 className="size-4" aria-hidden="true" />
          <span className="sr-only">Delete</span>
        </IconButton>
      </div>
    </li>
  )
}

function DeleteDialog({ artifact, onClose }: { readonly artifact: ArtifactSummary; readonly onClose: () => void }) {
  const [result, remove] = useAtom(deleteArtifactAtom, { mode: "promiseExit" })
  const [failed, setFailed] = useState(false)
  const confirm = async () => {
    setFailed(false)
    const exit = await remove({ payload: { id: artifact.id }, reactivityKeys: deleteArtifactKeys })
    if (exit._tag === "Success") onClose()
    else setFailed(true)
  }
  return (
    <ConfirmDialog
      title="Delete this artifact?"
      action="Delete for good"
      busy={result.waiting}
      error={failed ? "The artifact could not be deleted. Reload the page and try again." : undefined}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      The links to “{artifact.title}” will stop working for everyone. This cannot be undone.
    </ConfirmDialog>
  )
}

function EmptyList({ filtered }: { readonly filtered: boolean }) {
  if (filtered) return <Notice title="Nothing matches these filters">Remove a filter to see more.</Notice>
  return (
    <Notice title="Nothing published yet">
      <p>Connect the CLI, then publish a file or folder:</p>
      <div className="mt-5">
        <Commands lines={[`artiflow auth login ${location.origin}`, "artiflow publish report.html"]} />
      </div>
    </Notice>
  )
}

function ArtifactList({ filter }: { readonly filter: ArtifactFilter }) {
  const [result, loadMore] = useAtom(artifactsAtom(filter))
  const [deleting, setDeleting] = useState<ArtifactSummary>()
  const now = useNow()
  return (
    <>
      {AsyncResult.builder(result)
        .onInitial(() => <LoadingRows />)
        .onSuccess(({ items: pages }, { waiting }) => {
          const artifacts = pages.flatMap((page) => page.artifacts)
          if (artifacts.length === 0) return <EmptyList filtered={Object.keys(filter).length > 0} />
          return (
            <>
              <div className={`${columnsClass} ${columnHeadingClass} @max-4xl:hidden`} aria-hidden="true">
                <span>Artifact</span>
                <span>Source</span>
                <span>Size</span>
                <span>Published</span>
              </div>
              <ul className="isolate divide-y divide-line border-b border-line @max-4xl:border-t">
                {artifacts.map((artifact) => (
                  <ArtifactRow key={artifact.id} artifact={artifact} now={now} onDelete={() => setDeleting(artifact)} />
                ))}
              </ul>
              {pages.at(-1)?.nextCursor !== null && (
                <div className="mt-6 text-center">
                  <Button onClick={() => loadMore()} disabled={waiting}>
                    Show older artifacts
                  </Button>
                </div>
              )}
            </>
          )
        })
        .orElse(() => (
          <ErrorText>Your artifacts could not be loaded. Reload the page to try again.</ErrorText>
        ))}
      {deleting !== undefined && <DeleteDialog artifact={deleting} onClose={() => setDeleting(undefined)} />}
    </>
  )
}

export function ArtifactsPage() {
  const filter = useSearch({ from: "/" })
  const active = FILTERS.filter((name) => filter[name] !== undefined)
  return (
    <>
      <PageHeader title="Artifacts" description="Everything you and your agents published, latest first.">
        <SearchBox value={filter.search ?? ""} />
      </PageHeader>
      {active.length > 0 && (
        <ul className="-mt-2 mb-5 flex flex-wrap gap-2 text-[13px]">
          {active.map((name) => (
            <li key={name}>
              <Link
                to="/"
                search={({ [name]: _, ...others }) => others}
                aria-label={`Remove filter: ${FILTER_NAMES[name]} ${filter[name]}`}
                className="inline-flex min-h-7 items-center py-1 gap-2 rounded-md bg-tint px-2.5 font-medium break-all text-on-tint hover:opacity-80"
              >
                <span className="shrink-0 font-normal opacity-75">{FILTER_NAMES[name]}</span>
                {filter[name]}
                <X className="size-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ArtifactList filter={filter} />
    </>
  )
}
