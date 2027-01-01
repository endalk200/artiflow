import type { ArtifactId, RevisionNumber } from "@artiflow/contract"
import { useAtom } from "@effect/atom-react"
import type { Exit } from "effect"
import { useState } from "react"
import { deleteArtifactsAtom, removeRevisionsAtom } from "./api.ts"
import { ConfirmDialog } from "./components.tsx"
import { formatCount, formatSize } from "./format.ts"

interface Target {
  readonly id: ArtifactId
  readonly title: string
}

/** Runs a removal. When only some succeed, the others remain, so that trying again is about those. */
const useRemoval = <T extends Target>(
  targets: ReadonlyArray<T>,
  run: (targets: ReadonlyArray<T>) => Promise<Exit.Exit<ReadonlyArray<ArtifactId>, unknown>>,
  onDone: () => void,
) => {
  const [remaining, setRemaining] = useState(targets)
  const [failed, setFailed] = useState(false)
  const confirm = async () => {
    setFailed(false)
    const exit = await run(remaining)
    if (exit._tag === "Success" && exit.value.length === 0) {
      onDone()
      return
    }
    if (exit._tag === "Success") setRemaining(remaining.filter(({ id }) => exit.value.includes(id)))
    setFailed(true)
  }
  return { remaining, failed, confirm: () => void confirm() }
}

const LISTED_TITLES = 5

function Titles({ targets }: { readonly targets: ReadonlyArray<Target> }) {
  const unlisted = targets.length - LISTED_TITLES
  return (
    <ul className="mt-3 space-y-1 text-ink">
      {targets.slice(0, unlisted === 1 ? LISTED_TITLES + 1 : LISTED_TITLES).map((target) => (
        <li key={target.id} className="truncate">
          {target.title}
        </li>
      ))}
      {unlisted > 1 && <li className="text-muted">and {unlisted} more</li>}
    </ul>
  )
}

const sumSizes = (targets: ReadonlyArray<{ readonly size?: number }>) =>
  targets.reduce((total, { size = 0 }) => total + size, 0)

export interface DoomedArtifact extends Target {
  /** What all its revisions use together, when that is known. */
  readonly size?: number
}

export function DeleteArtifactsDialog({
  artifacts,
  onClose,
  onDeleted,
}: {
  readonly artifacts: ReadonlyArray<DoomedArtifact>
  readonly onClose: () => void
  readonly onDeleted: () => void
}) {
  const [result, remove] = useAtom(deleteArtifactsAtom, { mode: "promiseExit" })
  const { remaining, failed, confirm } = useRemoval(
    artifacts,
    (targets) => remove(targets.map(({ id }) => id)),
    onDeleted,
  )
  const [first] = remaining
  const single = remaining.length === 1 && first !== undefined
  const frees = remaining.some(({ size }) => size !== undefined)
    ? `This frees ${formatSize(sumSizes(remaining))}. `
    : ""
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
      onConfirm={confirm}
      onClose={onClose}
    >
      {single ? (
        `${frees}The links to “${first.title}” will stop working for everyone. This cannot be undone.`
      ) : (
        <>
          <p>{frees}Their links will stop working for everyone. This cannot be undone.</p>
          <Titles targets={remaining} />
        </>
      )}
    </ConfirmDialog>
  )
}

/** Earlier revisions of one artifact. */
export interface DoomedRevisions extends Target {
  readonly revisions: ReadonlyArray<RevisionNumber>
  /** What these revisions use together. */
  readonly size: number
}

export const countRevisions = (targets: ReadonlyArray<DoomedRevisions>) =>
  targets.reduce((total, { revisions }) => total + revisions.length, 0)

export function RemoveRevisionsDialog({
  targets,
  onClose,
  onRemoved,
}: {
  readonly targets: ReadonlyArray<DoomedRevisions>
  readonly onClose: () => void
  readonly onRemoved: () => void
}) {
  const [result, remove] = useAtom(removeRevisionsAtom, { mode: "promiseExit" })
  const { remaining, failed, confirm } = useRemoval(targets, (chosen) => remove(chosen), onRemoved)
  const count = countRevisions(remaining)
  const [first] = remaining
  const single = count === 1
  const oneArtifact = remaining.length === 1 && first !== undefined
  const what = single && oneArtifact ? `revision ${first.revisions[0]}` : formatCount(count, "earlier revision")
  return (
    <ConfirmDialog
      title={`Remove ${what} of ${oneArtifact ? `“${first.title}”` : formatCount(remaining.length, "artifact")}?`}
      action="Remove for good"
      decline={single ? "Keep it" : "Keep them"}
      busy={result.waiting}
      error={
        failed
          ? `${single ? "This revision" : "These revisions"} could not be removed. Reload the page and try again.`
          : undefined
      }
      onConfirm={confirm}
      onClose={onClose}
    >
      <p>
        This frees {formatSize(sumSizes(remaining))}. The artifact {oneArtifact ? "link keeps" : "links keep"} working.{" "}
        {single ? "The link to this revision will say that it was" : "Links to these revisions will say that they were"}{" "}
        removed. This cannot be undone.
      </p>
      {!oneArtifact && <Titles targets={remaining} />}
    </ConfirmDialog>
  )
}
