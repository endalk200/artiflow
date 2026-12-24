import { ArtifactId, RPC_PATH } from "@artiflow/contract"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { describeFiles, publish, rpc, signIn, slowUpload, upload, type Credentials, type TestFile } from "./api.ts"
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
const begin = (files: ReadonlyArray<TestFile>, entry: string | null = null) =>
  rpc(origin, owner, (client) =>
    client.BeginPublish({ title: "T", entry: entry as never, files: describeFiles(files), source: {}, tags: [] }),
  )

describe("publishing", () => {
  it("stays invisible until every file has arrived", async () => {
    const files = [text("a.txt"), text("b.txt")]
    const target = await begin(files, "a.txt")
    await upload(origin, owner, target, text("a.txt"))

    await expect(rpc(origin, {}, (client) => client.GetArtifact({ id: target.id }))).rejects.toMatchObject({
      _tag: "ArtifactNotFound",
    })
    expect((await fetch(`${origin}/c/${target.id}/a.txt`)).status).toBe(404)
    expect((await fetch(`${origin}/c/${target.id}@1/a.txt`)).status).toBe(404)
    await expect(rpc(origin, owner, (client) => client.CompletePublish(target))).rejects.toMatchObject({
      _tag: "UploadIncomplete",
      missing: ["b.txt"],
    })

    await upload(origin, owner, target, text("b.txt"))
    const first = await rpc(origin, owner, (client) => client.CompletePublish(target))
    const again = await rpc(origin, owner, (client) => client.CompletePublish(target))
    expect(again).toEqual(first)
    expect((await fetch(`${origin}/c/${target.id}/b.txt`)).status).toBe(200)
  })

  it("accepts only the declared files, with the declared size, before completion", async () => {
    const target = await begin([text("a.txt")])
    expect((await upload(origin, {}, target, text("a.txt"))).status).toBe(401)
    expect((await upload(origin, owner, target, text("other.txt"))).status).toBe(404)
    expect((await upload(origin, owner, target, text("a.txt", "longer than declared"))).status).toBe(400)
    expect((await upload(origin, owner, target, text("a.txt"))).status).toBe(204)
    await rpc(origin, owner, (client) => client.CompletePublish(target))
    expect((await upload(origin, owner, target, text("a.txt", "hacks"))).status).toBe(404)
  })

  it("never lets a slow upload replace a file that is already published", async () => {
    const target = await begin([text("a.txt", "1234567890")])
    const slow = await slowUpload(origin, owner, target, text("a.txt", "abcdefghij"))
    expect((await upload(origin, owner, target, text("a.txt", "1234567890"))).status).toBe(204)
    await rpc(origin, owner, (client) => client.CompletePublish(target))
    await slow.finish()
    expect(await (await fetch(`${origin}/c/${target.id}/a.txt`)).text()).toBe("1234567890")
  })

  it("accepts the same file twice, so that a client can retry", async () => {
    const target = await begin([text("a.txt")])
    expect((await upload(origin, owner, target, text("a.txt"))).status).toBe(204)
    expect((await upload(origin, owner, target, text("a.txt"))).status).toBe(204)
  })

  it("refuses a request that is far larger than any list of files", async () => {
    const response = await fetch(`${origin}${RPC_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([
        { _tag: "Request", id: "1", tag: "GetSession", payload: null, headers: [], x: "x".repeat(9e6) },
      ]),
    })
    expect(await response.text()).not.toContain("signedIn")
  })

  it.each([
    ["no files", [], null],
    ["too many files", ["1", "2", "3", "4"].map((path) => text(path)), null],
    ["duplicate paths", [text("a"), text("a")], null],
    ["an entry that is not in the artifact", [text("a")], "b"],
  ])("rejects %s", async (_, files, entry) => {
    await expect(begin(files, entry)).rejects.toMatchObject({ _tag: "PublishRejected" })
  })
})

describe("listing", () => {
  it("filters by tag, repository and title, newest first", async () => {
    const publishOne = (title: string, tags: ReadonlyArray<string>, repository: string) =>
      publish(origin, owner, [text("a.txt")], { title, tags, source: { repository } })
    await publishOne("Revenue chart", ["chart", "q3"], "me/finance")
    await publishOne("Checkout flow", ["design"], "me/shop")
    await publishOne("Traffic chart", ["chart"], "me/shop")

    const titles = async (filter: { tag?: string; repository?: string; search?: string }) =>
      (await rpc(origin, owner, (client) => client.ListArtifacts({ filter, cursor: null }))).artifacts.map(
        (a) => a.title,
      )
    expect(await titles({ tag: "chart" })).toEqual(["Traffic chart", "Revenue chart"])
    expect(await titles({ repository: "me/shop" })).toEqual(["Traffic chart", "Checkout flow"])
    expect(await titles({ tag: "chart", repository: "me/shop" })).toEqual(["Traffic chart"])
    expect(await titles({ search: "FLOW" })).toEqual(["Checkout flow"])
    expect(await titles({ search: "%" })).toEqual([])
  })

  it("does not show the source or tags to visitors", async () => {
    const { id } = await publish(origin, owner, [text("a.txt")], { tags: ["private"], source: { repository: "me/x" } })
    const visible = await rpc(origin, {}, (client) => client.GetArtifact({ id }))
    expect(Object.keys(visible).toSorted()).toEqual(["createdAt", "entry", "files", "id", "revision", "title"])
    // The client drops fields it does not know, so the raw answer has to be checked as well.
    const raw = await fetch(`${origin}${RPC_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([{ _tag: "Request", id: "1", tag: "GetArtifact", payload: { id }, headers: [] }]),
    })
    const answer = await raw.text()
    expect(answer).toContain(id)
    expect(answer).not.toMatch(/private|me\/x|source|tags/)
  })
})

describe("deleting", () => {
  it("ends the link at once and cannot be repeated", async () => {
    const { id } = await publish(origin, owner, [text("a.txt")])
    expect((await fetch(`${origin}/c/${id}/`)).status).toBe(200)
    await rpc(origin, owner, (client) => client.DeleteArtifact({ id }))
    expect((await fetch(`${origin}/c/${id}/`)).status).toBe(404)
    expect((await fetch(`${origin}/c/${id}@1/a.txt`)).status).toBe(404)
    await expect(rpc(origin, owner, (client) => client.DeleteArtifact({ id }))).rejects.toMatchObject({
      _tag: "ArtifactNotFound",
    })
  })

  it("reports an artifact that never existed", async () => {
    const id = ArtifactId.make("0".repeat(24))
    await expect(rpc(origin, owner, (client) => client.DeleteArtifact({ id }))).rejects.toMatchObject({
      _tag: "ArtifactNotFound",
    })
  })
})
