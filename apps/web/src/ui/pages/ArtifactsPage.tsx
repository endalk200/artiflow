import { type ArtifactFilter, type ArtifactId, artifactLinkPath, type ArtifactSummary } from "@artiflow/contract"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { BookMarked, Folder, GitBranch, type LucideIcon, Pencil, Search, Trash2 } from "lucide-react"
import { type ComponentProps, type Ref, useEffect, useRef, useState } from "react"
import { artifactCountsAtom, artifactsAtom, deleteArtifactsAtom } from "../api.ts"
import { ArtifactFilters, FilterLink, type FilterName } from "../ArtifactFilters.tsx"
import {
  Button,
  Checkbox,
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
import { EditArtifactsDialog } from "../EditArtifactsDialog.tsx"
import { useNow } from "../useNow.ts"
import { formatAge, formatCount, formatDateTime, formatSize } from "../format.ts"

const SOURCES = [
  ["repository", BookMarked],
  ["branch", GitBranch],
  ["directory", Folder],
] as const satisfies ReadonlyArray<readonly [FilterName, LucideIcon]>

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

const columnsClass =
  "grid grid-cols-[1rem_minmax(0,1fr)] gap-x-4 @4xl:gap-x-6 @4xl:grid-cols-[1rem_minmax(0,1fr)_minmax(0,17rem)_4.5rem_6.5rem_4.5rem]"

function ArtifactRow({
  artifact,
  now,
  selected,
  onSelect,
  onDelete,
}: {
  readonly artifact: ArtifactSummary
  readonly now: number
  readonly selected: boolean
  readonly onSelect: (selected: boolean, range: boolean) => void
  readonly onDelete: () => void
}) {
  return (
    <li
      className={`${columnsClass} relative gap-y-2 py-4 transition-colors before:absolute before:-inset-x-4 before:inset-y-0 before:-z-10 before:transition-colors ${selected ? "before:bg-tint/50" : "hover:before:bg-raised/60"} @max-4xl:pr-20`}
    >
      <div className="pt-1">
        <Checkbox name={`Select ${artifact.title}`} checked={selected} onChange={onSelect} />
      </div>
      <div className="min-w-0 @4xl:-ml-2">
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
      <div className="col-start-2 flex min-w-0 flex-wrap content-start gap-x-4 gap-y-1 text-[13px] leading-5 text-muted empty:hidden @4xl:col-start-auto @4xl:empty:block">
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
      <div className="contents text-[13px] leading-5 text-muted @max-4xl:col-start-2 @max-4xl:flex @max-4xl:gap-3">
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

const LISTED_TITLES = 5

function DeleteDialog({
  artifacts,
  onClose,
  onDeleted,
}: {
  readonly artifacts: ReadonlyArray<ArtifactSummary>
  readonly onClose: () => void
  readonly onDeleted: () => void
}) {
  const [result, remove] = useAtom(deleteArtifactsAtom, { mode: "promiseExit" })
  // Shrinks when only some could be deleted, so that trying again is about the others.
  const [remaining, setRemaining] = useState(artifacts)
  const [failed, setFailed] = useState(false)
  const confirm = async () => {
    setFailed(false)
    const exit = await remove(remaining.map((artifact) => artifact.id))
    if (exit._tag === "Success" && exit.value.length === 0) {
      onDeleted()
      return
    }
    if (exit._tag === "Success") setRemaining(remaining.filter((artifact) => exit.value.includes(artifact.id)))
    setFailed(true)
  }
  const [first] = remaining
  const single = remaining.length === 1 && first !== undefined
  const unlisted = remaining.length - LISTED_TITLES
  return (
    <ConfirmDialog
      title={single ? "Delete this artifact?" : `Delete ${remaining.length} artifacts?`}
      action="Delete for good"
      decline={single ? "Keep it" : "Keep them"}
      busy={result.waiting}
      error={
        failed
          ? `${single ? "This artifact" : "These artifacts"} could not be deleted. Reload the page and try again.`
          : undefined
      }
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      {single ? (
        `The links to “${first.title}” will stop working for everyone. This cannot be undone.`
      ) : (
        <>
          <p>Their links will stop working for everyone. This cannot be undone.</p>
          <ul className="mt-3 space-y-1 text-ink">
            {remaining.slice(0, unlisted === 1 ? LISTED_TITLES + 1 : LISTED_TITLES).map((artifact) => (
              <li key={artifact.id} className="truncate">
                {artifact.title}
              </li>
            ))}
            {unlisted > 1 && <li className="text-muted">and {unlisted} more</li>}
          </ul>
        </>
      )}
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

function BarButton({ danger = false, ...props }: ComponentProps<"button"> & { readonly danger?: boolean }) {
  return (
    <button
      type="button"
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors ${danger ? "hover:bg-danger-tint hover:text-danger" : "hover:bg-raised"}`}
      {...props}
    />
  )
}

/** The headings of the columns. While artifacts are selected, it shows what can be done with them instead. */
function ListBar(props: {
  readonly selectAll: Ref<HTMLInputElement | null>
  readonly total: number | undefined
  readonly listed: number
  readonly selected: number
  readonly onSelectAll: (selected: boolean) => void
  readonly onEdit: () => void
  readonly onDelete: () => void
}) {
  const { listed, selected, total } = props
  return (
    // Stays in view, because a selection often starts far down the list.
    <div className="sticky top-0 z-20 -mx-4 bg-page px-4">
      <div className={`${columnsClass} h-12 items-center border-y border-line font-mono text-xs text-muted`}>
        <Checkbox
          ref={props.selectAll}
          name="Select all"
          checked={selected === listed}
          indeterminate={selected > 0 && selected < listed}
          onChange={(checked) => props.onSelectAll(checked)}
        />
        {selected === 0 ? (
          <>
            <span className="@4xl:-ml-2">{total === undefined ? "Artifact" : formatCount(total, "artifact")}</span>
            <span className="@max-4xl:hidden" aria-hidden="true">
              Source
            </span>
            <span className="@max-4xl:hidden" aria-hidden="true">
              Size
            </span>
            <span className="@max-4xl:hidden" aria-hidden="true">
              Published
            </span>
          </>
        ) : (
          <fieldset
            aria-label="Selected artifacts"
            className="col-span-full col-start-2 flex items-center gap-1 font-sans text-ink @4xl:-ml-2"
          >
            <span className="mr-2 text-[13px] font-medium">{selected} selected</span>
            <BarButton onClick={props.onEdit}>
              <Pencil className="size-3.5" aria-hidden="true" />
              Edit
            </BarButton>
            <BarButton danger onClick={props.onDelete}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete
            </BarButton>
          </fieldset>
        )}
      </div>
      {/* Always here, because screen readers announce only what changes in a place that they already know. */}
      <span className="sr-only" aria-live="polite">
        {selected > 0 && `${selected} selected`}
      </span>
    </div>
  )
}

function ArtifactRows({
  artifacts,
  total,
}: {
  readonly artifacts: ReadonlyArray<ArtifactSummary>
  readonly total: number | undefined
}) {
  const now = useNow()
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<ArtifactId>>(new Set())
  const anchor = useRef<ArtifactId>(undefined)
  const [editing, setEditing] = useState<ReadonlyArray<ArtifactSummary>>()
  const [deleting, setDeleting] = useState<ReadonlyArray<ArtifactSummary>>()
  // A finished change can remove the button that started it, so the keyboard goes on from the top of the list.
  const selectAll = useRef<HTMLInputElement>(null)
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    if (changes > 0) selectAll.current?.focus({ preventScroll: true })
  }, [changes])
  // Only what is listed counts, so that nothing out of sight is ever edited or deleted.
  const selected = artifacts.filter((artifact) => selectedIds.has(artifact.id))

  /** Selects one artifact, or with a range everything between it and the one that was chosen before. */
  const select = (index: number, on: boolean, range: boolean) => {
    const from = range ? artifacts.findIndex((artifact) => artifact.id === anchor.current) : -1
    const chosen = artifacts.slice(
      from === -1 ? index : Math.min(from, index),
      (from === -1 ? index : Math.max(from, index)) + 1,
    )
    const next = new Set(selectedIds)
    for (const { id } of chosen) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelectedIds(next)
    anchor.current = artifacts[index]?.id
  }

  return (
    <>
      <ListBar
        selectAll={selectAll}
        total={total}
        listed={artifacts.length}
        selected={selected.length}
        onSelectAll={(on) => setSelectedIds(new Set(on ? artifacts.map((artifact) => artifact.id) : []))}
        onEdit={() => setEditing(selected)}
        onDelete={() => setDeleting(selected)}
      />
      <ul className="isolate divide-y divide-line border-b border-line">
        {artifacts.map((artifact, index) => (
          <ArtifactRow
            key={artifact.id}
            artifact={artifact}
            now={now}
            selected={selectedIds.has(artifact.id)}
            onSelect={(on, range) => select(index, on, range)}
            onDelete={() => setDeleting([artifact])}
          />
        ))}
      </ul>
      {editing !== undefined && (
        <EditArtifactsDialog
          artifacts={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined)
            setSelectedIds(new Set())
            setChanges(changes + 1)
          }}
        />
      )}
      {deleting !== undefined && (
        <DeleteDialog
          artifacts={deleting}
          onClose={() => setDeleting(undefined)}
          onDeleted={() => {
            setDeleting(undefined)
            setChanges(changes + 1)
          }}
        />
      )}
    </>
  )
}

function ArtifactList({ filter, total }: { readonly filter: ArtifactFilter; readonly total: number | undefined }) {
  const [result, loadMore] = useAtom(artifactsAtom(filter))
  // After a failed reload this is still what was there before, together with what the owner is doing with it.
  const pages = Option.getOrUndefined(AsyncResult.value(result))?.items
  if (pages === undefined) {
    return AsyncResult.isFailure(result) ? (
      <ErrorText>Your artifacts could not be loaded. Reload the page to try again.</ErrorText>
    ) : (
      <LoadingRows />
    )
  }
  const artifacts = pages.flatMap((page) => page.artifacts)
  if (artifacts.length === 0) return <EmptyList filtered={Object.keys(filter).length > 0} />
  return (
    <>
      <ArtifactRows artifacts={artifacts} total={total} />
      <div className="mt-6 space-y-4 text-center empty:hidden">
        {AsyncResult.isFailure(result) && (
          <ErrorText>The list could not be loaded again, so it can be out of date. Reload the page.</ErrorText>
        )}
        {pages.at(-1)?.nextCursor !== null && (
          <Button onClick={() => loadMore()} disabled={result.waiting}>
            Show older artifacts
          </Button>
        )}
      </div>
    </>
  )
}

/** The counts for a filter. While they load, these are still the ones before, so that the page does not jump. */
const useCounts = (filter: ArtifactFilter) => {
  const result = useAtomValue(artifactCountsAtom(filter))
  const current = AsyncResult.isSuccess(result) ? result.value : undefined
  const [latest, setLatest] = useState(current)
  if (current !== undefined && current !== latest) setLatest(current)
  // Old numbers above another list would be wrong, so after a failure there are none.
  return current ?? (AsyncResult.isFailure(result) ? undefined : latest)
}

export function ArtifactsPage() {
  const filter = useSearch({ from: "/" })
  const counts = useCounts(filter)
  return (
    <>
      <PageHeader title="Artifacts" description="Everything you and your agents published, latest first.">
        <SearchBox value={filter.search ?? ""} />
      </PageHeader>
      <ArtifactFilters filter={filter} counts={counts} />
      {/* Another filter is another list, which starts without a selection. */}
      <ArtifactList key={JSON.stringify(filter)} filter={filter} total={counts?.total} />
    </>
  )
}
