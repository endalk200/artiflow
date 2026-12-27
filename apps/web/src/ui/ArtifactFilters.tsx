import type { ArtifactCounts, ArtifactFilter, ValueCount } from "@artiflow/contract"
import { Link } from "@tanstack/react-router"
import { X } from "lucide-react"
import { type ReactNode, useState } from "react"

const FILTER_NAMES = { tag: "Tag", repository: "Repository", branch: "Branch", directory: "Folder" } as const
export type FilterName = keyof typeof FILTER_NAMES

/** Adds a filter to the others. Naming a repository ends the search for artifacts without one. */
const withFilter = (filter: ArtifactFilter, name: FilterName, value: string): ArtifactFilter => {
  const { missing, ...others } = filter
  return { ...others, ...(missing === undefined || name === "repository" ? {} : { missing }), [name]: value }
}

const withoutFilter = (filter: ArtifactFilter, name: FilterName): ArtifactFilter => {
  const { [name]: _, ...others } = filter
  return others
}

/** A detail of one artifact, which shows everything else that shares it. */
export function FilterLink({ name, value }: { readonly name: FilterName; readonly value: string }) {
  return (
    <Link
      to="/"
      search={(previous) => withFilter(previous, name, value)}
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

/** The name of a repository, with less weight on the owner, which is often the same for all of them. */
export function RepositoryName({ value }: { readonly value: string }) {
  const start = value.lastIndexOf("/") + 1
  return (
    <span className="break-all">
      <span className="opacity-65">{value.slice(0, start)}</span>
      {value.slice(start)}
    </span>
  )
}

interface Choice {
  readonly key: string
  readonly label: ReactNode
  /** Unknown while the counts load. */
  readonly count: number | undefined
  /** Says what choosing this once more removes. NULL means that it is not chosen. */
  readonly active: string | null
  readonly search: ArtifactFilter
  /** Stays visible while the row is folded. */
  readonly pinned: boolean
}

function ChoiceLink({ choice }: { readonly choice: Choice }) {
  const { active, count, label, search } = choice
  return (
    <Link
      to="/"
      search={search}
      {...(active === null ? {} : { "aria-label": `Remove filter: ${active}` })}
      // A link that removes a filter leads to part of the current address, which the router would call the current page.
      activeOptions={{ exact: true }}
      className={`inline-flex min-h-7 items-center gap-1.5 rounded-md px-2 py-1 leading-5 transition-colors ${
        active === null
          ? "text-muted hover:bg-raised hover:text-ink"
          : "bg-tint font-medium text-on-tint hover:opacity-80"
      }`}
    >
      <span className="min-w-0 break-all">{label}</span>
      {count !== undefined && <span className="font-mono text-xs opacity-70">{count}</span>}
      {active !== null && <X className="size-3.5 shrink-0" aria-hidden="true" />}
    </Link>
  )
}

const FIRST_CHOICES = 8

function ChoiceRow({ name, choices }: { readonly name: string; readonly choices: ReadonlyArray<Choice> }) {
  const [expanded, setExpanded] = useState(false)
  // A button that hides a single choice would save no space.
  const collapsible = choices.length > FIRST_CHOICES + 1
  const shown =
    expanded || !collapsible ? choices : choices.filter((choice, index) => index < FIRST_CHOICES || choice.pinned)
  return (
    <div className="flex gap-x-3 @max-2xl:flex-col">
      <h2 className="w-20 shrink-0 font-mono text-xs leading-7 text-muted">{name}</h2>
      <ul className="-ml-2 flex min-w-0 flex-wrap gap-x-1 @2xl:ml-0">
        {shown.map((choice) => (
          <li key={choice.key} className="max-w-full">
            <ChoiceLink choice={choice} />
          </li>
        ))}
        {collapsible && (
          <li>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              className="min-h-7 rounded-md px-2 text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink"
            >
              {expanded ? "Show fewer" : `${choices.length - shown.length} more`}
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}

/** The choices for one filter. The chosen value is always one of them, also when nothing matches it. */
const choicesFor = (
  name: FilterName,
  filter: ArtifactFilter,
  values: ReadonlyArray<ValueCount>,
  counted: boolean,
): ReadonlyArray<Choice> => {
  const chosen = filter[name]
  const isListed = values.some(({ value }) => value === chosen)
  const all: ReadonlyArray<{ readonly value: string; readonly count: number | undefined }> =
    chosen === undefined || isListed ? values : [{ value: chosen, count: counted ? 0 : undefined }, ...values]
  return all.map(({ value, count }) => ({
    key: value,
    label: name === "repository" ? <RepositoryName value={value} /> : value,
    count,
    active: value === chosen ? `${FILTER_NAMES[name]} ${value}` : null,
    // It explains what the list shows.
    pinned: value === chosen,
    search: value === chosen ? withoutFilter(filter, name) : withFilter(filter, name, value),
  }))
}

const repositoryChoices = (filter: ArtifactFilter, counts: ArtifactCounts | undefined): ReadonlyArray<Choice> => {
  const choices = choicesFor("repository", filter, counts?.repositories ?? [], counts !== undefined)
  const { missing, repository: _, ...others } = filter
  const count = counts?.withoutRepository
  if (missing === undefined && (count === undefined || count === 0)) return choices
  const without: Choice = {
    key: "",
    pinned: true,
    label: "No repository",
    count,
    active: missing === undefined ? null : "No repository",
    search: missing === undefined ? { ...others, missing: "repository" } : others,
  }
  return [...choices, without]
}

/** Shows which repositories and tags there are, and which filters are on. */
export function ArtifactFilters({
  filter,
  counts,
}: {
  readonly filter: ArtifactFilter
  readonly counts: ArtifactCounts | undefined
}) {
  const rows = [
    ["Repository", repositoryChoices(filter, counts)],
    ["Tag", choicesFor("tag", filter, counts?.tags ?? [], counts !== undefined)],
    // An artifact shows its own branch and folder. There are too many of them to offer here.
    ["Branch", choicesFor("branch", filter, [], false)],
    ["Folder", choicesFor("directory", filter, [], false)],
  ] as const
  const used = rows.filter(([, choices]) => choices.length > 0)
  if (used.length === 0) return null
  return (
    <section aria-label="Filters" className="-mt-1 mb-6 space-y-1 text-[13px] @max-2xl:space-y-2">
      {used.map(([name, choices]) => (
        <ChoiceRow key={name} name={name} choices={choices} />
      ))}
    </section>
  )
}
