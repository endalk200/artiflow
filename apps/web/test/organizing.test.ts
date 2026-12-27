import { ArtifactId, type ArtifactChanges, type ArtifactFilter } from "@artiflow/contract"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { connectCli, describeFiles, publish, rpc, signIn, type Credentials } from "./api.ts"
import { startWorker } from "./startWorker.ts"

let origin: string
let stop: () => Promise<void>
let owner: Credentials
beforeAll(async () => {
  const worker = await startWorker()
  origin = worker.origin
  stop = worker.stop
  owner = (await signIn(origin)).browser
})
afterAll(() => stop?.())

const file = { path: "a.txt", contentType: "text/plain", body: "a" }
const list = async (filter: ArtifactFilter = {}) =>
  (await rpc(origin, owner, (client) => client.ListArtifacts({ filter, cursor: null }))).artifacts
const count = (filter: ArtifactFilter = {}) => rpc(origin, owner, (client) => client.CountArtifacts({ filter }))
const edit = (ids: ReadonlyArray<ArtifactId>, changes: Partial<ArtifactChanges>) =>
  rpc(origin, owner, (client) => client.EditArtifacts({ ids, changes: { addTags: [], removeTags: [], ...changes } }))

beforeEach(async () => {
  const artifacts = await list()
  await Promise.all(artifacts.map(({ id }) => rpc(origin, owner, (client) => client.DeleteArtifact({ id }))))
})

describe("counting", () => {
  it("counts each repository and tag, the most used first, and leaves out unfinished uploads", async () => {
    await publish(origin, owner, [file], { tags: ["report"], source: { repository: "me/shop" } })
    await publish(origin, owner, [file], { tags: ["report", "chart"], source: { repository: "me/shop" } })
    await publish(origin, owner, [file], { tags: ["design"], source: { repository: "me/finance" } })
    await publish(origin, owner, [file])
    await rpc(origin, owner, (client) =>
      client.BeginPublish({ title: "T", entry: null, files: describeFiles([file]), source: {}, tags: ["never"] }),
    )
    expect(await count()).toEqual({
      total: 4,
      repositories: [
        { value: "me/shop", count: 2 },
        { value: "me/finance", count: 1 },
      ],
      withoutRepository: 1,
      tags: [
        { value: "report", count: 2 },
        { value: "chart", count: 1 },
        { value: "design", count: 1 },
      ],
    })
  })

  it("keeps the other choices of a filter available, and narrows everything else", async () => {
    await publish(origin, owner, [file], { title: "One", tags: ["report"], source: { repository: "me/shop" } })
    await publish(origin, owner, [file], { title: "Two", tags: ["chart"], source: { repository: "me/finance" } })
    await publish(origin, owner, [file], { title: "Three", tags: ["chart"] })

    const shop = await count({ repository: "me/shop" })
    expect(shop).toMatchObject({ total: 1, withoutRepository: 1, tags: [{ value: "report", count: 1 }] })
    expect(shop.repositories.map(({ value }) => value)).toEqual(["me/finance", "me/shop"])

    const charts = await count({ tag: "chart" })
    expect(charts).toMatchObject({ total: 2, withoutRepository: 1 })
    expect(charts.repositories).toEqual([{ value: "me/finance", count: 1 }])
    expect(charts.tags.map(({ value }) => value)).toEqual(["chart", "report"])

    // The numbers have to agree with what the list then shows.
    expect((await list({ missing: "repository" })).map(({ title }) => title)).toEqual(["Three"])
    expect(await count({ missing: "repository" })).toMatchObject({ total: 1, tags: [{ value: "chart", count: 1 }] })
    expect(await count({ search: "nothing" })).toEqual({ total: 0, repositories: [], withoutRepository: 0, tags: [] })
  })
})

describe("editing", () => {
  it("changes the repository and tags of the chosen artifacts only, and not their order", async () => {
    const first = await publish(origin, owner, [file], { title: "First", tags: ["old", "kept"] })
    const second = await publish(origin, owner, [file], { title: "Second" })
    const other = await publish(origin, owner, [file], { title: "Other", tags: ["old"] })
    await edit([first.id, second.id], { repository: "me/shop", addTags: ["new", "kept"], removeTags: ["old"] })
    expect(await list()).toMatchObject([
      { id: other.id, tags: ["old"], source: {} },
      { id: second.id, tags: ["kept", "new"], source: { repository: "me/shop" } },
      { id: first.id, tags: ["kept", "new"], source: { repository: "me/shop" } },
    ])
  })

  it("forgets the branch when the repository changes, and only then", async () => {
    const source = { repository: "me/shop", branch: "main" }
    const { id } = await publish(origin, owner, [file], { source })
    await edit([id], { addTags: ["x"] })
    await edit([id], { repository: "me/shop" })
    expect((await list())[0]?.source).toEqual(source)
    await edit([id], { repository: "me/finance" })
    expect((await list())[0]?.source).toEqual({ repository: "me/finance" })
    await edit([id], { repository: null })
    expect((await list())[0]?.source).toEqual({})
  })

  it("keeps a branch that was recorded without a repository when the owner fills it in", async () => {
    const { id } = await publish(origin, owner, [file], { source: { branch: "main" } })
    await edit([id], { repository: "me/shop" })
    expect((await list())[0]?.source).toEqual({ repository: "me/shop", branch: "main" })
  })

  it("changes more artifacts than a statement has parameters, and skips deleted ones", async () => {
    const { id } = await publish(origin, owner, [file])
    const gone = Array.from({ length: 300 }, (_, n) => ArtifactId.make(String(n).padStart(24, "0")))
    await edit([...gone, id], { repository: "me/shop", addTags: ["many"] })
    expect(await count()).toMatchObject({ total: 1, tags: [{ value: "many", count: 1 }] })
  })

  it("is for the owner's browser only", async () => {
    const { id } = await publish(origin, owner, [file])
    const { cli } = await connectCli(origin, owner)
    for (const caller of [{}, cli]) {
      const attempt = rpc(origin, caller, (client) =>
        client.EditArtifacts({ ids: [id], changes: { addTags: ["x"], removeTags: [] } }),
      )
      await expect(attempt).rejects.toMatchObject({ _tag: "Unauthorized" })
      await expect(rpc(origin, caller, (client) => client.CountArtifacts({ filter: {} }))).rejects.toMatchObject({
        _tag: "Unauthorized",
      })
    }
    expect((await list())[0]?.tags).toEqual([])
  })
})
