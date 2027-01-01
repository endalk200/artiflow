import { ArtifactId, RevisionNumber, type StoredArtifact } from "@artiflow/contract"
import { describe, expect, it } from "vitest"
import { findStored, usageByDay } from "../src/ui/storage.ts"

const today = (hour: number) => new Date(2026, 5, 15, hour).getTime()
const daysAgo = (days: number, hour = 12) => new Date(2026, 5, 15 - days, hour).getTime()

const artifact = (
  name: string,
  revisions: ReadonlyArray<readonly [number: number, size: number, createdAt: number]>,
  details: Partial<StoredArtifact> = {},
): StoredArtifact => {
  const [first, ...others] = revisions.map(([number, size, createdAt]) => ({
    number: RevisionNumber.make(number),
    size,
    createdAt,
  }))
  if (first === undefined) throw new Error("An artifact has at least one revision")
  return {
    id: ArtifactId.make(name.padEnd(24, "0")),
    title: name,
    repository: null,
    tags: [],
    revisions: [first, ...others],
    removedRevisions: 0,
    ...details,
  }
}

describe("the used space by day", () => {
  it("splits each day into what was the latest revision then, and the ones before it", () => {
    const stored = [
      artifact("a", [
        [1, 10, daysAgo(200)],
        [3, 20, daysAgo(1)],
      ]),
      artifact("b", [[1, 5, today(9)]]),
    ]
    expect(usageByDay(stored, today(10), 2)).toMatchObject([
      { start: daysAgo(2, 0), total: 10, latest: 10, added: [] },
      { start: daysAgo(1, 0), total: 30, latest: 20, added: [{ title: "a", size: 20 }] },
      { start: daysAgo(0, 0), total: 35, latest: 25, added: [{ title: "b", size: 5 }] },
    ])
  })

  it("counts from midnight to midnight, and lists the largest of a day first", () => {
    const stored = [
      artifact("late", [[1, 1, daysAgo(1, 23)]]),
      artifact("early", [
        [1, 2, daysAgo(0, 0)],
        [2, 3, today(1)],
      ]),
      artifact("big", [[1, 9, today(2)]]),
    ]
    const [yesterday, now] = usageByDay(stored, today(10), 1)
    expect(yesterday?.added.map(({ title }) => title)).toEqual(["late"])
    expect(now?.added).toMatchObject([
      { title: "big", size: 9 },
      { title: "early", size: 5 },
    ])
  })

  it("has every date once, also when the clock changes", () => {
    const days = usageByDay([], today(10), 365)
    expect(new Set(days.map(({ start }) => new Date(start).toDateString())).size).toBe(366)
    expect(days.every(({ start }) => new Date(start).getHours() === 0)).toBe(true)
  })
})

it("finds stored artifacts by every filter, and sorts them by all their revisions together", () => {
  const stored = [
    artifact("small", [[1, 8, daysAgo(40)]], { repository: "me/a", tags: ["x"] }),
    artifact(
      "large",
      [
        [1, 5, daysAgo(90)],
        [2, 5, daysAgo(3)],
      ],
      { tags: ["x"] },
    ),
  ]
  const find = (filter: Parameters<typeof findStored>[1]) =>
    findStored(stored, filter, today(10)).map(({ title }) => title)
  expect(find({})).toEqual(["large", "small"])
  expect(find({ repository: "me/a" })).toEqual(["small"])
  expect(find({ missing: "repository" })).toEqual(["large"])
  expect(find({ tag: "x", olderThan: "30" })).toEqual(["small"])
  expect(find({ tag: "y" })).toEqual([])
})
