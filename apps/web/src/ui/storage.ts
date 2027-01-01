import { SourceText, type StoredArtifact, Tag } from "@artiflow/contract"
import { Schema } from "effect"

const DAY_MILLIS = 24 * 60 * 60 * 1000

/** Which artifacts the Storage page lists. It is part of the address, where every value is text. */
export const StorageFilter = Schema.Struct({
  repository: Schema.optionalKey(SourceText),
  /** Only artifacts that no repository was recorded for. */
  missing: Schema.optionalKey(Schema.Literal("repository")),
  tag: Schema.optionalKey(Tag),
  /** Only artifacts whose latest revision is older than this many days. */
  olderThan: Schema.optionalKey(Schema.Literals(["7", "30", "60"])),
})
export type StorageFilter = typeof StorageFilter.Type

export type StoredRevision = StoredArtifact["revisions"][number]

export const sumOf = <Item>(items: ReadonlyArray<Item>, read: (item: Item) => number) =>
  items.reduce((total, item) => total + read(item), 0)

export const latestOf = ({ revisions }: StoredArtifact): StoredRevision => revisions.at(-1) ?? revisions[0]
export const earlierOf = ({ revisions }: StoredArtifact): ReadonlyArray<StoredRevision> => revisions.slice(0, -1)
export const totalSize = ({ revisions }: StoredArtifact) => sumOf(revisions, ({ size }) => size)
export const earlierSize = (artifact: StoredArtifact) => sumOf(earlierOf(artifact), ({ size }) => size)

/** The artifacts that a filter matches, largest first. */
export const findStored = (artifacts: ReadonlyArray<StoredArtifact>, filter: StorageFilter, now: number) =>
  artifacts
    .filter(
      (artifact) =>
        (filter.repository === undefined || artifact.repository === filter.repository) &&
        (filter.missing === undefined || artifact.repository === null) &&
        (filter.tag === undefined || artifact.tags.includes(filter.tag)) &&
        (filter.olderThan === undefined || latestOf(artifact).createdAt < now - Number(filter.olderThan) * DAY_MILLIS),
    )
    .toSorted((a, b) => totalSize(b) - totalSize(a))

export interface DayUsage {
  /** When the day begins, in the time zone of the browser. */
  readonly start: number
  /** What was used at the end of the day. */
  readonly total: number
  /** The part of it that the revisions used which were the latest ones on that day. */
  readonly latest: number
  /** What was published on that day, largest first. */
  readonly added: ReadonlyArray<{ readonly id: string; readonly title: string; readonly size: number }>
}

/** How the used space grew up to today. It knows only what is still stored, so a removal also changes the past. */
export const usageByDay = (
  artifacts: ReadonlyArray<StoredArtifact>,
  now: number,
  days: number,
): ReadonlyArray<DayUsage> =>
  Array.from({ length: days + 1 }, (_, index) => {
    // Set by date, because a day has 23 or 25 hours when the clock changes.
    const midnight = new Date(now)
    midnight.setHours(0, 0, 0, 0)
    midnight.setDate(midnight.getDate() - (days - index))
    const start = midnight.getTime()
    const end = midnight.setDate(midnight.getDate() + 1)
    const published = artifacts.map(({ revisions }) => revisions.filter(({ createdAt }) => createdAt < end))
    return {
      start,
      total: sumOf(published, (revisions) => sumOf(revisions, ({ size }) => size)),
      latest: sumOf(published, (revisions) => revisions.at(-1)?.size ?? 0),
      added: artifacts
        .map(({ id, title }, position) => ({
          id,
          title,
          size: sumOf(
            (published[position] ?? []).filter(({ createdAt }) => createdAt >= start),
            ({ size }) => size,
          ),
        }))
        .filter(({ size }) => size > 0)
        .toSorted((a, b) => b.size - a.size),
    }
  })
