import { ArtifactId } from "@artiflow/contract"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { beginRevision, finish, publish, revise, rpc, signIn, upload, type Credentials, type TestFile } from "./api.ts"
import { startWorker } from "./startWorker.ts"

let origin: string
let stop: () => Promise<void>
let owner: Credentials
beforeAll(async () => {
  const worker = await startWorker({ MAX_FILES_PER_ARTIFACT: "3" })
  origin = worker.origin
  stop = worker.stop
  owner = (await signIn(origin)).browser
})
afterAll(() => stop?.())

const text = (path: string, body = path): TestFile => ({ path, contentType: "text/plain", body })
const read = async (path: string) => {
  const response = await fetch(`${origin}${path}`)
  return response.ok ? response.text() : response.status
}
const get = (id: ArtifactId) => rpc(origin, {}, (client) => client.GetArtifact({ id }))
const find = async (filter: { tag?: string; repository?: string; search?: string }) =>
  (await rpc(origin, owner, (client) => client.ListArtifacts({ filter, cursor: null }))).artifacts

describe("a revision", () => {
  it("replaces what the links show, and leaves the previous revision at its own link", async () => {
    const { id } = await publish(origin, owner, [text("a.txt", "one"), text("only-in-one.txt")])
    expect(await revise(origin, owner, id, [text("a.txt", "two")])).toMatchObject({ id, revision: 2 })
    expect(await read(`/c/${id}/`)).toBe("two")
    expect(await read(`/c/${id}/only-in-one.txt`)).toBe(404)
    expect(await read(`/c/${id}@1/`)).toBe("one")
    expect(await read(`/c/${id}@1/only-in-one.txt`)).toBe("only-in-one.txt")
    expect(await read(`/c/${id}@2/`)).toBe("two")
    expect(await get(id)).toMatchObject({ revision: 2, files: [{ path: "a.txt" }] })
  })

  it("changes nothing until it is complete", async () => {
    const { id } = await publish(origin, owner, [text("a.txt", "one")], { title: "Before", tags: ["kept"] })
    const files = [text("a.txt", "two"), text("b.txt")]
    const target = await beginRevision(origin, owner, id, files, { title: "After", tags: ["added"] })
    await upload(origin, owner, target, text("a.txt", "two"))
    await expect(rpc(origin, owner, (client) => client.CompletePublish(target))).rejects.toMatchObject({
      _tag: "UploadIncomplete",
    })
    expect(await read(`/c/${id}/`)).toBe("one")
    expect(await read(`/c/${id}@2/`)).toBe(404)
    expect(await get(id)).toMatchObject({ title: "Before", revision: 1 })
    expect((await find({ tag: "kept" })).map((artifact) => artifact.title)).toEqual(["Before"])
    expect(await find({ tag: "added" })).toEqual([])

    expect(await finish(origin, owner, target, files)).toMatchObject({ title: "After", revision: 2 })
    expect(await find({ tag: "added" })).toMatchObject([{ id, title: "After", tags: ["added", "kept"] }])
  })

  it("keeps the title, tags and source when it does not mention them", async () => {
    const source = { repository: "me/kept" }
    const { id } = await publish(origin, owner, [text("a.txt")], { title: "Q3 report", tags: ["finance"], source })
    await revise(origin, owner, id, [text("b.txt")])
    expect(await find({ repository: "me/kept" })).toMatchObject([{ id, title: "Q3 report", tags: ["finance"], source }])
  })

  it("moves the artifact to the top of the list, with the date of the revision", async () => {
    const first = await publish(origin, owner, [text("a.txt")], { title: "Order first", tags: ["order"] })
    const second = await publish(origin, owner, [text("a.txt")], { title: "Order second", tags: ["order"] })
    expect((await find({ tag: "order" })).map(({ id }) => id)).toEqual([second.id, first.id])
    const revised = await revise(origin, owner, first.id, [text("a.txt"), text("b.txt")])
    expect(await find({ tag: "order" })).toMatchObject([
      { id: first.id, revision: 2, fileCount: 2, createdAt: revised.createdAt },
      { id: second.id },
    ])
    expect(revised.createdAt).toBeGreaterThan(first.createdAt)
  })

  it("appears once in a list of several pages, at the place of its latest revision", async () => {
    const details = { tags: ["paged"] }
    const oldest = await publish(origin, owner, [text("a.txt")], details)
    const others = await Promise.all(Array.from({ length: 51 }, () => publish(origin, owner, [text("a.txt")], details)))
    await revise(origin, owner, oldest.id, [text("a.txt", "two")])
    const pageAfter = (cursor: string | null) =>
      rpc(origin, owner, (client) => client.ListArtifacts({ filter: { tag: "paged" }, cursor }))
    const first = await pageAfter(null)
    const second = await pageAfter(first.nextCursor)
    expect([first.artifacts.length, second.artifacts.length, second.nextCursor]).toEqual([50, 2, null])
    const ids = [...first.artifacts, ...second.artifacts].map(({ id }) => id)
    expect(ids[0]).toBe(oldest.id)
    expect(new Set(ids)).toEqual(new Set([oldest, ...others].map(({ id }) => id)))
  })

  it("keeps every revision when two are published at the same time, and the highest number is the latest", async () => {
    const { id } = await publish(origin, owner, [text("a.txt", "one")], { title: "One" })
    const [left, right] = await Promise.all([
      beginRevision(origin, owner, id, [text("a.txt", "left")], { title: "Left", tags: ["left"] }),
      beginRevision(origin, owner, id, [text("a.txt", "right")], { title: "Right", tags: ["right"] }),
    ])
    expect(new Set([left.revision, right.revision])).toEqual(new Set([2, 3]))
    const [lower, higher] = left.revision === 2 ? (["left", "right"] as const) : (["right", "left"] as const)
    const targets = { left, right }
    await finish(origin, owner, targets[higher], [text("a.txt", higher)])
    // The lower number arrives last. It is kept, but it must not take over again.
    await finish(origin, owner, targets[lower], [text("a.txt", lower)])

    expect(await read(`/c/${id}/`)).toBe(higher)
    expect(await read(`/c/${id}@2/`)).toBe(lower)
    expect(await get(id)).toMatchObject({ revision: 3, title: higher === "left" ? "Left" : "Right" })
    expect((await find({ tag: "left" }))[0]?.tags).toEqual(["left", "right"])
  })

  it("follows the same rules as a new artifact", async () => {
    const { id } = await publish(origin, owner, [text("a.txt")])
    for (const files of [[], ["1", "2", "3", "4"].map((path) => text(path)), [text("a"), text("a")]]) {
      await expect(beginRevision(origin, owner, id, files)).rejects.toMatchObject({ _tag: "PublishRejected" })
    }
    await expect(beginRevision(origin, {}, id, [text("a.txt")])).rejects.toMatchObject({ _tag: "Unauthorized" })
  })

  it("needs an artifact that is published", async () => {
    const notFound = { _tag: "ArtifactNotFound" }
    const missing = ArtifactId.make("0".repeat(24))
    await expect(beginRevision(origin, owner, missing, [text("a.txt")])).rejects.toMatchObject(notFound)
    const begun = await rpc(origin, owner, (client) =>
      client.BeginPublish({
        title: "T",
        entry: null,
        files: [{ path: "a.txt" as never, size: 1, contentType: "text/plain" }],
        source: {},
        tags: [],
      }),
    )
    await expect(beginRevision(origin, owner, begun.id, [text("a.txt")])).rejects.toMatchObject(notFound)
  })

  it("cannot bring a deleted artifact back", async () => {
    const { id } = await publish(origin, owner, [text("a.txt")])
    await revise(origin, owner, id, [text("a.txt", "two")])
    const target = await beginRevision(origin, owner, id, [text("a.txt", "three")], { tags: ["x"] })
    await upload(origin, owner, target, text("a.txt", "three"))
    await rpc(origin, owner, (client) => client.DeleteArtifact({ id }))
    await expect(rpc(origin, owner, (client) => client.CompletePublish(target))).rejects.toMatchObject({
      _tag: "ArtifactNotFound",
    })
    for (const link of [`/c/${id}/`, `/c/${id}@1/`, `/c/${id}@2/`, `/c/${id}@3/`]) expect(await read(link)).toBe(404)
  })
})
