import { type ArtifactFilter, artifactLinkPath, type ArtifactSummary } from "@artiflow/contract"
import { useAtom } from "@effect/atom-react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { artifactsAtom, deleteArtifactAtom, deleteArtifactKeys } from "../api.ts"
import { Button, ConfirmDialog, CopyButton, ErrorText, inputClass, Notice } from "../components.tsx"
import { formatCount, formatDate, formatSize } from "../format.ts"

const FILTER_NAMES = { tag: "Tag", repository: "Repository", branch: "Branch", directory: "Folder" } as const
type FilterName = keyof typeof FILTER_NAMES
const FILTERS = ["tag", "repository", "branch", "directory"] as const satisfies ReadonlyArray<FilterName>

function FilterLink({ name, value }: { readonly name: FilterName; readonly value: string }) {
  return (
    <Link
      to="/"
      search={(previous) => ({ ...previous, [name]: value })}
      title={`Show only this ${FILTER_NAMES[name].toLowerCase()}`}
      className={
        name === "tag" ? "rounded bg-tint px-1.5 py-0.5 text-ink hover:underline" : "hover:text-ink hover:underline"
      }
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
    <input
      type="search"
      aria-label="Search titles"
      placeholder="Search titles"
      maxLength={100}
      value={text}
      onChange={(event) => change(event.target.value)}
      className={`${inputClass} sm:max-w-64`}
    />
  )
}

function ArtifactRow({ artifact, onDelete }: { readonly artifact: ArtifactSummary; readonly onDelete: () => void }) {
  const { source } = artifact
  const details: Array<readonly [string, ReactNode]> = [
    ["date", formatDate(artifact.createdAt)],
    ["size", `${formatCount(artifact.fileCount, "file")}, ${formatSize(artifact.totalSize)}`],
  ]
  for (const name of ["repository", "branch", "directory"] as const) {
    const value = source[name]
    if (value !== undefined) details.push([name, <FilterLink key={name} name={name} value={value} />])
  }
  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <Link to="/a/$id" params={{ id: artifact.id }} className="font-medium break-words hover:underline">
          {artifact.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm break-all text-muted">
          {details.map(([key, value]) => (
            <span key={key}>{value}</span>
          ))}
          {artifact.tags.map((tag) => (
            <FilterLink key={tag} name="tag" value={tag} />
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        <CopyButton text={`${location.origin}${artifactLinkPath(artifact.id)}`}>Copy link</CopyButton>
        <Button kind="danger" onClick={onDelete} aria-label={`Delete ${artifact.title}`}>
          Delete
        </Button>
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
      <pre className="mt-4 overflow-x-auto rounded-lg border border-line bg-surface p-4 text-left text-sm text-ink">
        {`artiflow auth login ${location.origin}\nartiflow publish report.html`}
      </pre>
    </Notice>
  )
}

function ArtifactList({ filter }: { readonly filter: ArtifactFilter }) {
  const [result, loadMore] = useAtom(artifactsAtom(filter))
  const [deleting, setDeleting] = useState<ArtifactSummary>()
  return (
    <>
      {AsyncResult.builder(result)
        .onInitial(() => <p className="py-12 text-center text-muted">Loading…</p>)
        .onSuccess(({ items: pages }, { waiting }) => {
          const artifacts = pages.flatMap((page) => page.artifacts)
          if (artifacts.length === 0) return <EmptyList filtered={Object.keys(filter).length > 0} />
          return (
            <>
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {artifacts.map((artifact) => (
                  <ArtifactRow key={artifact.id} artifact={artifact} onDelete={() => setDeleting(artifact)} />
                ))}
              </ul>
              {pages.at(-1)?.nextCursor !== null && (
                <div className="mt-4 text-center">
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
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold">Artifacts</h1>
        <SearchBox value={filter.search ?? ""} />
      </div>
      {active.length > 0 && (
        <ul className="mb-4 flex flex-wrap gap-2 text-sm">
          {active.map((name) => (
            <li key={name}>
              <Link
                to="/"
                search={({ [name]: _, ...others }) => others}
                aria-label={`Remove filter: ${FILTER_NAMES[name]} ${filter[name]}`}
                className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 hover:bg-tint"
              >
                <span className="text-muted">{FILTER_NAMES[name]}</span>
                {filter[name]}
                <span aria-hidden="true">×</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ArtifactList filter={filter} />
    </>
  )
}
