import { type ArtifactChanges, type ArtifactSummary, repositoryFromRemote, Tag } from "@artiflow/contract"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Plus, X } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { artifactCountsAtom, editArtifactsAtom, editArtifactsKeys } from "./api.ts"
import { RepositoryName } from "./ArtifactFilters.tsx"
import { Button, Dialog, ErrorText, inputClass } from "./components.tsx"

const SUGGESTIONS = 5
const EVERYTHING = {}
const isTag = Schema.is(Tag)

/** Turns "Place field, Draft" into tags. Nothing comes back when one of them cannot be a tag. */
const readTags = (text: string): ReadonlyArray<string> | undefined => {
  const tags = text
    .split(",")
    .map((part) => part.trim().toLowerCase().replaceAll(/\s+/g, "-"))
    .filter((tag) => tag !== "")
  return tags.every((tag) => isTag(tag)) ? tags : undefined
}

const suggest = (values: ReadonlyArray<string>, typed: string, taken: ReadonlyArray<string>) =>
  values
    .filter((value) => !taken.includes(value) && value.toLowerCase().includes(typed.toLowerCase()))
    .slice(0, SUGGESTIONS)

/** Accepts what people copy, such as the address of a remote. */
const readRepository = (text: string): string =>
  (repositoryFromRemote(text) ?? text.trim()).replace(/(?:\.git)?\/*$/, "")

function Suggestions({
  name,
  values,
  onChoose,
  children,
}: {
  readonly name: string
  readonly values: ReadonlyArray<string>
  readonly onChoose: (value: string) => void
  readonly children: (value: string) => ReactNode
}) {
  if (values.length === 0) return null
  return (
    <ul aria-label={name} className="mt-1.5 -ml-1.5 flex flex-wrap gap-x-0.5 text-[13px]">
      {values.map((value) => (
        <li key={value} className="max-w-full">
          <button
            type="button"
            onClick={() => onChoose(value)}
            className="rounded px-1.5 py-0.5 text-left leading-5 text-muted transition-colors hover:bg-raised hover:text-ink"
          >
            {children(value)}
          </button>
        </li>
      ))}
    </ul>
  )
}

function TagChip(props: {
  readonly tag: string
  /** How many of the artifacts have this tag, when not all of them do. */
  readonly share: string | undefined
  readonly onAddToAll: () => void
  readonly onRemove: () => void
}) {
  const buttonClass = "flex size-6 items-center justify-center rounded text-muted transition-colors hover:text-ink"
  return (
    <li
      className={`flex max-w-full items-center rounded border border-line-strong pl-2 text-[13px] leading-6 ${props.share === undefined ? "bg-raised" : "border-dashed"}`}
    >
      <span className="min-w-0 break-all">{props.tag}</span>
      {props.share !== undefined && (
        <>
          <span className="ml-1.5 shrink-0 text-xs text-muted">{props.share}</span>
          <button
            type="button"
            className={buttonClass}
            onClick={props.onAddToAll}
            aria-label={`Add ${props.tag} to all`}
            title="Add to all"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </>
      )}
      <button
        type="button"
        className={buttonClass}
        onClick={props.onRemove}
        aria-label={`Remove ${props.tag}`}
        title="Remove"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  )
}

/** Changes the repository and the tags of one or more artifacts. Whatever the owner leaves alone stays as it is. */
export function EditArtifactsDialog({
  artifacts,
  onClose,
  onSaved,
}: {
  readonly artifacts: ReadonlyArray<ArtifactSummary>
  readonly onClose: () => void
  readonly onSaved: () => void
}) {
  const id = useId()
  const [result, edit] = useAtom(editArtifactsAtom, { mode: "promiseExit" })
  const counts = Option.getOrUndefined(AsyncResult.value(useAtomValue(artifactCountsAtom(EVERYTHING))))
  const knownRepositories = counts?.repositories.map(({ value }) => value) ?? []
  const [failed, setFailed] = useState(false)

  const repositories = new Set(artifacts.map(({ source }) => source.repository ?? ""))
  // Several repositories have no common value to show, so an empty field keeps them all.
  const mixed = repositories.size > 1
  const [before = ""] = mixed ? [] : repositories
  const [repositoryText, setRepositoryText] = useState(before)
  // Only what the owner types is read as an address. A recorded name stays as it is, even if it ends in ".git".
  const repository =
    repositoryText === before || knownRepositories.includes(repositoryText)
      ? repositoryText
      : readRepository(repositoryText)
  const losesBranch =
    repository !== before &&
    artifacts.some(({ source }) => source.branch && source.repository && source.repository !== repository)

  const present = new Map<string, number>()
  for (const tag of artifacts.flatMap(({ tags }) => tags)) present.set(tag, (present.get(tag) ?? 0) + 1)
  const isOnAll = (tag: string) => present.get(tag) === artifacts.length
  const [added, setAdded] = useState<ReadonlyArray<string>>([])
  const [removed, setRemoved] = useState<ReadonlyArray<string>>([])
  const [tagText, setTagText] = useState("")
  const [tagRefused, setTagRefused] = useState(false)
  const shownTags = [
    ...[...present.keys()].toSorted().filter((tag) => !removed.includes(tag)),
    ...added.filter((tag) => !present.has(tag)),
  ]

  const withTags = (tags: ReadonlyArray<string>) => ({
    added: [...new Set([...added, ...tags.filter((tag) => !isOnAll(tag))])],
    removed: removed.filter((tag) => !tags.includes(tag)),
  })
  const addTags = (tags: ReadonlyArray<string>) => {
    const next = withTags(tags)
    setAdded(next.added)
    setRemoved(next.removed)
    setTagText("")
    setTagRefused(false)
  }
  const removeTag = (tag: string) => {
    setAdded(added.filter((other) => other !== tag))
    if (present.has(tag)) setRemoved([...removed, tag])
  }
  const enterTags = () => {
    const tags = readTags(tagText)
    if (tags === undefined) setTagRefused(true)
    else addTags(tags)
  }

  const changed = repository !== before || added.length > 0 || removed.length > 0 || tagText.trim() !== ""
  const save = async () => {
    // A tag that is typed but not entered yet is meant to count.
    const typed = readTags(tagText)
    if (typed === undefined) {
      setTagRefused(true)
      return
    }
    const tags = withTags(typed)
    const changes: ArtifactChanges = {
      ...(repository === before ? {} : { repository: repository === "" ? null : repository }),
      addTags: tags.added,
      removeTags: tags.removed,
    }
    setFailed(false)
    const exit = await edit({
      payload: { ids: artifacts.map((artifact) => artifact.id), changes },
      reactivityKeys: editArtifactsKeys,
    })
    if (exit._tag === "Success") onSaved()
    else setFailed(true)
  }

  const suggestedRepositories = suggest(
    knownRepositories,
    // What the field starts with is not a search, so the other repositories are offered right away.
    repository === before ? "" : repository,
    [repository],
  )
  const suggestedTags = suggest(counts?.tags.map(({ value }) => value) ?? [], tagText.trim(), shownTags)

  const labelClass = "mb-1.5 block text-[13px] font-medium"
  const [only] = artifacts
  return (
    <Dialog
      title={
        artifacts.length === 1 && only !== undefined ? `Edit “${only.title}”` : `Edit ${artifacts.length} artifacts`
      }
      busy={result.waiting}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose} disabled={result.waiting}>
            Cancel
          </Button>
          <Button kind="primary" type="submit" form={`${id}-form`} disabled={!changed || result.waiting}>
            Save
          </Button>
        </>
      }
    >
      <p className="mt-1.5 text-sm text-muted">Only you can see these details.</p>
      <form
        id={`${id}-form`}
        className="mt-5 space-y-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (changed && !result.waiting) void save()
        }}
      >
        <div>
          <label htmlFor={`${id}-repository`} className={labelClass}>
            Repository
          </label>
          <input
            id={`${id}-repository`}
            value={repositoryText}
            onChange={(event) => setRepositoryText(event.target.value)}
            placeholder={mixed ? "Different ones. Type one to replace them all" : "owner/name"}
            maxLength={300}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className={inputClass}
          />
          <Suggestions name="Known repositories" values={suggestedRepositories} onChoose={setRepositoryText}>
            {(value) => <RepositoryName value={value} />}
          </Suggestions>
          {repository !== repositoryText.trim() && (
            <p className="mt-1.5 text-[13px] break-all text-muted">Saved as {repository}</p>
          )}
          {losesBranch && (
            <p className="mt-1.5 text-[13px] text-muted">
              The recorded branch goes away, because it belongs to the old repository.
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${id}-tags`} className={labelClass}>
            Tags
          </label>
          {shownTags.length > 0 && (
            <ul aria-label="Chosen tags" className="mb-2 flex flex-wrap gap-1.5">
              {shownTags.map((tag) => (
                <TagChip
                  key={tag}
                  tag={tag}
                  share={isOnAll(tag) || added.includes(tag) ? undefined : `${present.get(tag)} of ${artifacts.length}`}
                  onAddToAll={() => addTags([tag])}
                  onRemove={() => removeTag(tag)}
                />
              ))}
            </ul>
          )}
          <input
            id={`${id}-tags`}
            value={tagText}
            onChange={(event) => {
              setTagText(event.target.value)
              setTagRefused(false)
            }}
            onKeyDown={(event) => {
              // With nothing typed, Enter saves the form as usual.
              if (event.key !== "," && (event.key !== "Enter" || tagText.trim() === "")) return
              event.preventDefault()
              enterTags()
            }}
            placeholder="Add a tag"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={tagRefused}
            className={inputClass}
          />
          <Suggestions name="Known tags" values={suggestedTags} onChoose={(tag) => addTags([tag])}>
            {(value) => <span className="break-all">{value}</span>}
          </Suggestions>
          {tagRefused && (
            <div className="mt-2">
              <ErrorText>
                A tag starts with a letter from a to z or a digit. After that, it can also have “.”, “_” and “-”, up to
                50 characters.
              </ErrorText>
            </div>
          )}
        </div>
        {failed && <ErrorText>The changes could not be saved. Try again.</ErrorText>}
      </form>
    </Dialog>
  )
}
