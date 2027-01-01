import { artifactLinkPath, type StoredArtifact } from "@artiflow/contract"
import { useAtomValue } from "@effect/atom-react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChevronDown, ExternalLink, History, Trash2, X } from "lucide-react"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { storageAtom } from "../api.ts"
import {
  BarButton,
  Button,
  ButtonLink,
  Checkbox,
  ErrorText,
  IconButton,
  LoadingRows,
  Notice,
  PageHeader,
} from "../components.tsx"
import { formatCount, formatDate, formatSize } from "../format.ts"
import { GrowthChart } from "../GrowthChart.tsx"
import {
  countRevisions,
  DeleteArtifactsDialog,
  type DoomedArtifact,
  type DoomedRevisions,
  RemoveRevisionsDialog,
} from "../RemovalDialogs.tsx"
import { readSearch } from "../readSearch.ts"
import {
  earlierOf,
  earlierSize,
  findStored,
  latestOf,
  StorageFilter,
  type StoredRevision,
  sumOf,
  totalSize,
} from "../storage.ts"
import { useNow } from "../useNow.ts"
import { useSelection } from "../useSelection.ts"

function FilterSelect({
  name,
  value,
  onChange,
  children,
}: {
  readonly name: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly children: ReactNode
}) {
  return (
    <label className="flex min-w-0 items-center gap-2 text-[13px] text-muted max-sm:w-full max-sm:justify-between">
      <span className="shrink-0">{name}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 max-w-56 min-w-0 rounded-md border border-line-strong bg-surface px-2 text-[13px] text-ink md:h-8"
      >
        {children}
      </select>
    </label>
  )
}

/** Every value once, in order, together with the chosen one, which the address can name although nothing has it. */
const choices = (values: ReadonlyArray<string>, chosen: string | undefined) =>
  [...new Set(chosen === undefined ? values : [...values, chosen])].toSorted()

// A name cannot be empty, and these cannot be names, so they stay apart from every repository.
const ANY = ""
const NO_REPOSITORY = "\n"
const AGES = ["7", "30", "60"] as const

function Filters({
  artifacts,
  filter,
}: {
  readonly artifacts: ReadonlyArray<StoredArtifact>
  readonly filter: StorageFilter
}) {
  const navigate = useNavigate({ from: "/storage" })
  const apply = (search: StorageFilter) => void navigate({ search, replace: true, resetScroll: false })
  const { repository, missing, tag, olderThan, ...none } = filter
  const byRepository = {
    ...(repository === undefined ? {} : { repository }),
    ...(missing === undefined ? {} : { missing }),
  }
  const byTag = tag === undefined ? {} : { tag }
  const byAge = olderThan === undefined ? {} : { olderThan }
  const repositories = artifacts.flatMap((artifact) => artifact.repository ?? [])
  return (
    <section className="mt-10 mb-5 flex flex-wrap items-center gap-x-6 gap-y-2.5" aria-label="Filters">
      <FilterSelect
        name="Repository"
        value={missing === undefined ? (repository ?? ANY) : NO_REPOSITORY}
        onChange={(value) =>
          apply({
            ...(value === ANY ? {} : value === NO_REPOSITORY ? { missing: "repository" } : { repository: value }),
            ...byTag,
            ...byAge,
          })
        }
      >
        <option value={ANY}>All</option>
        {choices(repositories, repository).map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        {(missing !== undefined || repositories.length < artifacts.length) && (
          <option value={NO_REPOSITORY}>No repository</option>
        )}
      </FilterSelect>
      <FilterSelect
        name="Tag"
        value={tag ?? ANY}
        onChange={(value) => apply({ ...byRepository, ...(value === ANY ? {} : { tag: value }), ...byAge })}
      >
        <option value={ANY}>All</option>
        {choices(
          artifacts.flatMap((artifact) => artifact.tags),
          tag,
        ).map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </FilterSelect>
      <FilterSelect
        name="Last published"
        value={olderThan ?? ANY}
        onChange={(value) => {
          const days = AGES.find((age) => age === value)
          apply({ ...byRepository, ...byTag, ...(days === undefined ? {} : { olderThan: days }) })
        }}
      >
        <option value={ANY}>Any time</option>
        {AGES.map((days) => (
          <option key={days} value={days}>
            More than {days} days ago
          </option>
        ))}
      </FilterSelect>
      {Object.keys(filter).length > 0 && (
        <BarButton onClick={() => apply(none)}>
          <X className="size-3.5" aria-hidden="true" />
          Clear
        </BarButton>
      )}
    </section>
  )
}

const columnsClass =
  "grid grid-cols-[1rem_minmax(0,1fr)_2.25rem] items-center gap-x-4 @3xl:grid-cols-[1rem_minmax(0,1fr)_15rem_4.5rem_6.5rem_2.25rem] @3xl:gap-x-6"

function Revisions({
  artifact,
  onRemove,
}: {
  readonly artifact: StoredArtifact
  readonly onRemove: (revisions: ReadonlyArray<StoredRevision>) => void
}) {
  const latest = latestOf(artifact)
  const earlier = earlierOf(artifact)
  return (
    <div className="mb-4 rounded-lg bg-raised/50 px-4 py-2 @3xl:ml-10">
      <ol aria-label={`Revisions of ${artifact.title}`} className="divide-y divide-line text-[13px]">
        {artifact.revisions.toReversed().map((revision) => (
          <li
            key={revision.number}
            className="grid min-h-10 grid-cols-[minmax(0,1fr)_4.5rem_2.25rem] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_8rem_4.5rem_2.25rem]"
          >
            <span>
              Revision {revision.number}{" "}
              {revision === latest && (
                <span className="ml-1 rounded bg-tint px-1.5 py-0.5 text-xs text-on-tint">Latest</span>
              )}
              <span className="block text-xs text-muted sm:hidden">{formatDate(revision.createdAt)}</span>
            </span>
            <span className="text-muted max-sm:hidden">{formatDate(revision.createdAt)}</span>
            <span className="text-right font-mono text-xs">{formatSize(revision.size)}</span>
            {revision !== latest && (
              <IconButton
                kind="danger"
                name={`Remove revision ${revision.number}`}
                onClick={() => onRemove([revision])}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line py-2.5 text-[13px] text-muted">
        <p className="max-w-prose">
          {artifact.removedRevisions > 0 && `${formatCount(artifact.removedRevisions, "revision")} removed. `}
          The artifact link shows the latest revision, so that one stays. To replace it, publish a new one.
        </p>
        <div className="flex flex-wrap gap-2">
          {/* Titles can be the same, and a removal is permanent, so the owner can look first and keep this page. */}
          <ButtonLink href={artifactLinkPath(artifact.id)} target="_blank" rel="noopener">
            <ExternalLink className="size-3.5" aria-hidden="true" />
            Open artifact
          </ButtonLink>
          {earlier.length > 1 && <Button onClick={() => onRemove(earlier)}>Remove all {earlier.length} earlier</Button>}
        </div>
      </div>
    </div>
  )
}

/** How much the latest revision and the earlier ones use, next to the largest artifact. */
function SizeBar({ artifact, largest }: { readonly artifact: StoredArtifact; readonly largest: number }) {
  const width = (bytes: number) => ({ width: `${(bytes / largest) * 100}%` })
  const latest = latestOf(artifact).size
  const earlier = earlierSize(artifact)
  return (
    <span className="flex h-2.5 gap-0.5 @max-3xl:order-last @max-3xl:col-start-2 @max-3xl:mt-2" aria-hidden="true">
      <span className="min-w-px bg-latest last:rounded-r" style={width(latest)} />
      {earlier > 0 && <span className="min-w-px rounded-r bg-earlier" style={width(earlier)} />}
    </span>
  )
}

function StorageRow({
  artifact,
  largest,
  selected,
  onSelect,
  onRemove,
}: {
  readonly artifact: StoredArtifact
  readonly largest: number
  readonly selected: boolean
  readonly onSelect: (selected: boolean, range: boolean) => void
  readonly onRemove: (revisions: ReadonlyArray<StoredRevision>) => void
}) {
  const [open, setOpen] = useState(false)
  const size = formatSize(totalSize(artifact))
  const revisions = formatCount(artifact.revisions.length, "revision")
  return (
    <li>
      <div
        className={`${columnsClass} relative py-3 before:absolute before:-inset-x-4 before:inset-y-0 before:-z-10 before:transition-colors ${selected ? "before:bg-tint/50" : "hover:before:bg-raised/60"}`}
      >
        <Checkbox name={`Select ${artifact.title}`} checked={selected} onChange={onSelect} />
        <div className="min-w-0 @3xl:-ml-2">
          {/* The button covers the row, so that a click anywhere on it shows the revisions, and pointing at it the sizes. */}
          <button
            type="button"
            aria-expanded={open}
            title={`Latest revision ${formatSize(latestOf(artifact).size)}, earlier revisions ${formatSize(earlierSize(artifact))}`}
            onClick={() => setOpen(!open)}
            className="text-left text-[15px] leading-5 font-medium tracking-[-0.005em] break-words after:absolute after:-inset-x-4 after:inset-y-0"
          >
            {artifact.title}
          </button>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {[artifact.repository ?? "No repository", ...artifact.tags].join(", ")}
          </p>
          <p className="mt-1 text-[13px] text-muted @3xl:hidden">
            <span className="mr-3 font-mono text-xs text-ink">{size}</span>
            {revisions}
          </p>
        </div>
        <SizeBar artifact={artifact} largest={largest} />
        <span className="text-right font-mono text-xs @max-3xl:hidden">{size}</span>
        <span className="text-[13px] text-muted @max-3xl:hidden">{revisions}</span>
        <ChevronDown
          className={`size-4 justify-self-center text-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </div>
      {open && <Revisions artifact={artifact} onRemove={onRemove} />}
    </li>
  )
}

const toDoomedRevisions = (
  { id, title }: StoredArtifact,
  revisions: ReadonlyArray<StoredRevision>,
): DoomedRevisions => ({
  id,
  title,
  revisions: revisions.map(({ number }) => number),
  size: sumOf(revisions, ({ size }) => size),
})

/** The headings of the columns. While artifacts are selected, it shows what can be removed from them instead. */
function StorageBar(props: {
  readonly selectAll: Ref<HTMLInputElement | null>
  readonly matching: ReadonlyArray<StoredArtifact>
  readonly listed: number
  readonly selected: ReadonlyArray<StoredArtifact>
  readonly onSelectAll: (selected: boolean) => void
  readonly onRemove: (targets: ReadonlyArray<DoomedRevisions>) => void
  readonly onDelete: (targets: ReadonlyArray<DoomedArtifact>) => void
}) {
  const { matching, selected } = props
  const removable = selected
    .filter((artifact) => artifact.revisions.length > 1)
    .map((artifact) => toDoomedRevisions(artifact, earlierOf(artifact)))
  const doomed = selected.map((artifact) => ({ id: artifact.id, title: artifact.title, size: totalSize(artifact) }))
  const sizeClass = "font-mono text-xs font-normal text-muted"
  return (
    <div className="sticky top-0 z-20 -mx-4 bg-page px-4">
      <div className={`${columnsClass} min-h-12 border-y border-line font-mono text-xs text-muted`}>
        <Checkbox
          ref={props.selectAll}
          name="Select all"
          checked={selected.length > 0 && selected.length === props.listed}
          indeterminate={selected.length > 0 && selected.length < props.listed}
          onChange={(on) => props.onSelectAll(on)}
        />
        {selected.length === 0 ? (
          <>
            <span className="@3xl:-ml-2">
              {formatCount(matching.length, "artifact")}, {formatSize(sumOf(matching, totalSize))}
            </span>
            <span className="@max-3xl:hidden" aria-hidden="true">
              Latest and earlier
            </span>
            <span className="text-right @max-3xl:hidden" aria-hidden="true">
              Size
            </span>
          </>
        ) : (
          <fieldset
            aria-label="Selected artifacts"
            className="col-span-full col-start-2 flex flex-wrap items-center gap-x-1 py-1.5 font-sans text-ink @3xl:-ml-2"
          >
            <span className="mr-2 text-[13px] font-medium">{selected.length} selected</span>
            <BarButton disabled={removable.length === 0} onClick={() => props.onRemove(removable)}>
              <History className="size-3.5" aria-hidden="true" />
              Remove earlier revisions
              <span className={sizeClass}>{formatSize(sumOf(removable, ({ size }) => size))}</span>
            </BarButton>
            <BarButton danger onClick={() => props.onDelete(doomed)}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete
              <span className={sizeClass}>{formatSize(sumOf(doomed, ({ size }) => size))}</span>
            </BarButton>
          </fieldset>
        )}
      </div>
      {/* Always here, because screen readers announce only what changes in a place that they already know. */}
      <span className="sr-only" aria-live="polite">
        {selected.length > 0 && `${selected.length} selected`}
      </span>
    </div>
  )
}

const FIRST_ROWS = 12

function StorageList({
  matching,
  largest,
  onDone,
}: {
  /** Largest first. */
  readonly matching: ReadonlyArray<StoredArtifact>
  readonly largest: number
  /** Something was removed, and this says what. */
  readonly onDone: (message: string) => void
}) {
  const [unfolded, setUnfolded] = useState(false)
  // A button that hides a single artifact would save no space.
  const shown = unfolded || matching.length <= FIRST_ROWS + 1 ? matching : matching.slice(0, FIRST_ROWS)
  const folded = matching.slice(shown.length)
  const { selected, select, selectAll: selectEvery } = useSelection(shown)
  const [removing, setRemoving] = useState<ReadonlyArray<DoomedRevisions>>()
  const [deleting, setDeleting] = useState<ReadonlyArray<DoomedArtifact>>()
  // A finished removal takes away the button that started it, so the keyboard goes on from the top of the list.
  const selectAll = useRef<HTMLInputElement>(null)
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    if (changes > 0) selectAll.current?.focus({ preventScroll: true })
  }, [changes])
  const finish = (message: string) => {
    setRemoving(undefined)
    setDeleting(undefined)
    selectEvery(false)
    setChanges(changes + 1)
    onDone(message)
  }
  if (matching.length === 0) return <Notice title="Nothing matches these filters">Remove a filter to see more.</Notice>
  return (
    <>
      <StorageBar
        selectAll={selectAll}
        matching={matching}
        listed={shown.length}
        selected={selected}
        onSelectAll={selectEvery}
        onRemove={setRemoving}
        onDelete={setDeleting}
      />
      <ul aria-label="Artifacts" className="isolate divide-y divide-line border-b border-line">
        {shown.map((artifact, index) => (
          <StorageRow
            key={artifact.id}
            artifact={artifact}
            largest={largest}
            selected={selected.includes(artifact)}
            onSelect={(on, range) => select(index, on, range)}
            onRemove={(revisions) => setRemoving([toDoomedRevisions(artifact, revisions)])}
          />
        ))}
      </ul>
      {folded.length > 0 && (
        <div className="mt-6 text-center">
          <Button onClick={() => setUnfolded(true)}>
            Show {folded.length} smaller artifacts, {formatSize(sumOf(folded, totalSize))} together
          </Button>
        </div>
      )}
      {removing !== undefined && (
        <RemoveRevisionsDialog
          targets={removing}
          onClose={() => setRemoving(undefined)}
          onRemoved={() =>
            finish(
              `Removed ${formatCount(countRevisions(removing), "revision")} and freed ${formatSize(sumOf(removing, ({ size }) => size))}.`,
            )
          }
        />
      )}
      {deleting !== undefined && (
        <DeleteArtifactsDialog
          artifacts={deleting}
          onClose={() => setDeleting(undefined)}
          onDeleted={() =>
            finish(
              `Deleted ${formatCount(deleting.length, "artifact")} and freed ${formatSize(sumOf(deleting, ({ size = 0 }) => size))}.`,
            )
          }
        />
      )}
    </>
  )
}

const readFilter = readSearch(StorageFilter)

function StorageOverview({ artifacts }: { readonly artifacts: ReadonlyArray<StoredArtifact> }) {
  // The router adds back what the route refused, such as an age that is not one of the choices.
  const filter = readFilter(useSearch({ from: "/storage" }))
  const now = useNow()
  const [done, setDone] = useState<string>()
  return (
    <>
      {artifacts.length > 0 && (
        <>
          <section aria-label="Space used" className="border-t border-line pt-6">
            <p className="mb-6 text-[32px] leading-none font-semibold tracking-[-0.02em]">
              {formatSize(sumOf(artifacts, totalSize))}{" "}
              <span className="text-base font-normal tracking-normal text-muted">used</span>
            </p>
            <GrowthChart artifacts={artifacts} />
          </section>
          <Filters artifacts={artifacts} filter={filter} />
        </>
      )}
      <div aria-live="polite">
        {done !== undefined && (
          <p className="mb-4 flex items-center gap-x-4 rounded-lg bg-tint py-1 pr-1 pl-4 text-[13px] text-on-tint">
            {done}
            <span className="ml-auto">
              <IconButton name="Close this message" onClick={() => setDone(undefined)}>
                <X className="size-3.5" aria-hidden="true" />
              </IconButton>
            </span>
          </p>
        )}
      </div>
      {artifacts.length === 0 ? (
        <Notice title="Nothing stored yet">What you publish shows up here with its size.</Notice>
      ) : (
        // Another filter is another list, which starts folded and without a selection.
        <StorageList
          key={JSON.stringify(filter)}
          matching={findStored(artifacts, filter, now)}
          largest={Math.max(1, ...artifacts.map(totalSize))}
          onDone={setDone}
        />
      )}
    </>
  )
}

export function StoragePage() {
  const result = useAtomValue(storageAtom)
  // After a failed reload this is still what was there before.
  const artifacts = Option.getOrUndefined(AsyncResult.value(result))
  const failed = AsyncResult.isFailure(result)
  return (
    <>
      <PageHeader title="Storage" description="What your artifacts and their revisions take up, largest first." />
      {failed && (
        <div className="mb-6">
          <ErrorText>
            {artifacts === undefined
              ? "What is stored could not be loaded. Reload the page to try again."
              : "This page could not be loaded again, so it can be out of date. Reload the page."}
          </ErrorText>
        </div>
      )}
      {artifacts !== undefined ? <StorageOverview artifacts={artifacts} /> : !failed && <LoadingRows />}
    </>
  )
}
