import { ArtifactId, type RevisionNumber } from "@artiflow/contract"
import { afterAll, beforeAll, describe, it } from "vitest"
import {
  beginRevision,
  connectCli,
  finish,
  publish,
  revise,
  rpc,
  signIn,
  slowUpload,
  type Credentials,
  type TestFile,
} from "./api.ts"
import { startWorker } from "./startWorker.ts"

let worker: Awaited<ReturnType<typeof startWorker>>
let origin: string
let owner: Credentials
beforeAll(async () => {
  worker = await startWorker()
  origin = worker.origin
  owner = (await signIn(origin)).browser
})
afterAll(() => worker?.stop())

const text = (path: string, body = path): TestFile => ({ path, contentType: "text/plain", body })
const file = (body: string) => [text("a.txt", body)]
const remove = (id: ArtifactId, revisions: ReadonlyArray<number>, headers = owner) =>
  rpc(origin, headers, (client) =>
    client.RemoveRevisions({ id, revisions: revisions as ReadonlyArray<RevisionNumber> }),
  )
const stored = async (id: ArtifactId) =>
  (await rpc(origin, owner, (client) => client.GetStorage())).find((artifact) => artifact.id === id)
const sizes = async (id: ArtifactId) => (await stored(id))?.revisions.map(({ number, size }) => [number, size])
const get = (path: string, headers: Credentials = {}) => fetch(`${origin}${path}`, { headers })
const read = async (path: string) => {
  const response = await get(path)
  return response.ok ? response.text() : response.status
}

describe("what is stored", () => {
  it.concurrent("is the size of every published revision, oldest first", async ({ expect }) => {
    const details = { title: "Sized", tags: ["b", "a"], source: { repository: "me/sized" } }
    const { id, createdAt } = await publish(origin, owner, [text("a.txt", "1234"), text("b.txt", "12")], details)
    const second = await revise(origin, owner, id, file("123"))
    await beginRevision(origin, owner, id, file("unfinished"))
    expect(await stored(id)).toEqual({
      id,
      title: "Sized",
      repository: "me/sized",
      tags: ["a", "b"],
      revisions: [
        { number: 1, size: 6, createdAt },
        { number: 2, size: 3, createdAt: second.createdAt },
      ],
      removedRevisions: 0,
    })
  })

  it.concurrent("leaves out an artifact that is not published yet", async ({ expect }) => {
    const { id } = await rpc(origin, owner, (client) =>
      client.BeginPublish({
        title: "T",
        entry: null,
        files: [{ path: "a.txt" as never, size: 1, contentType: "text/plain" }],
        source: {},
        tags: [],
      }),
    )
    expect(await stored(id)).toBeUndefined()
  })
})

describe("removing revisions", () => {
  it.concurrent("stops their links at once and removes their files, and keeps everything else", async ({ expect }) => {
    const { id } = await publish(origin, owner, file("one"))
    await revise(origin, owner, id, file("three"))
    await revise(origin, owner, id, file("latest"))
    const etag = (await get(`/c/${id}@1/`)).headers.get("etag") ?? ""
    await remove(id, [1])

    expect((await get(`/c/${id}@1/`, { "if-none-match": etag })).status).toBe(410)
    expect((await get(`/c/${id}@1/a.txt`)).status).toBe(410)
    expect([await read(`/c/${id}@2/`), await read(`/c/${id}@3/`), await read(`/c/${id}/`)]).toEqual([
      "three",
      "latest",
      "latest",
    ])
    expect(await stored(id)).toMatchObject({ removedRevisions: 1 })
    expect(await sizes(id)).toEqual([
      [2, 5],
      [3, 6],
    ])
    const keys = [1, 2, 3].map((number) => `artifacts/${id}/${number}/a.txt`)
    expect(await Promise.all(keys.map(worker.hasStoredFile))).toEqual([false, true, true])

    // Removing it again changes nothing, and its number is never used again.
    await remove(id, [1, 2])
    expect(await sizes(id)).toEqual([[3, 6]])
    expect(await revise(origin, owner, id, file("next"))).toMatchObject({ revision: 4 })
  })

  it.concurrent("keeps the latest revision, and then removes none of the others either", async ({ expect }) => {
    const { id } = await publish(origin, owner, file("one"))
    await expect(remove(id, [1])).rejects.toMatchObject({ _tag: "RevisionInUse", revisions: [1] })
    await revise(origin, owner, id, file("two"))
    await expect(remove(id, [1, 2])).rejects.toMatchObject({ _tag: "RevisionInUse", revisions: [2] })
    expect([await read(`/c/${id}@1/`), await read(`/c/${id}/`)]).toEqual(["one", "two"])
    expect(await stored(id)).toMatchObject({ removedRevisions: 0 })
  })

  it.concurrent("leaves a revision alone that is still being published, also below the latest", async ({ expect }) => {
    const { id } = await publish(origin, owner, file("one"))
    const running = await beginRevision(origin, owner, id, file("two"))
    await revise(origin, owner, id, file("three"))
    await expect(remove(id, [1, 2])).rejects.toMatchObject({ _tag: "RevisionInUse", revisions: [2] })
    await remove(id, [1])

    expect(await finish(origin, owner, running, file("two"))).toMatchObject({ revision: 2 })
    expect([await read(`/c/${id}@2/`), await read(`/c/${id}/`)]).toEqual(["two", "three"])
    await remove(id, [2])
    expect((await get(`/c/${id}@2/`)).status).toBe(410)
    // A client that missed the first answer completes it again, which must not bring it back.
    await expect(rpc(origin, owner, (client) => client.CompletePublish(running))).rejects.toMatchObject({
      _tag: "ArtifactNotFound",
    })
  })

  it.concurrent("does not say that a revision was removed when it was never published", async ({ expect }) => {
    const { id } = await publish(origin, owner, file("one"))
    await beginRevision(origin, owner, id, file("unfinished"))
    await remove(id, [7])
    expect([await read(`/c/${id}@2/`), await read(`/c/${id}@7/`)]).toEqual([404, 404])
  })

  it.concurrent("needs an artifact, and deleting that ends the links to removed revisions too", async ({ expect }) => {
    const { id } = await publish(origin, owner, file("one"))
    await revise(origin, owner, id, file("two"))
    await remove(id, [1])
    await rpc(origin, owner, (client) => client.DeleteArtifact({ id }))
    expect(await read(`/c/${id}@1/`)).toBe(404)
    for (const missing of [id, ArtifactId.make("0".repeat(24))]) {
      await expect(remove(missing, [1])).rejects.toMatchObject({ _tag: "ArtifactNotFound" })
    }
  })

  // Runs on its own, like every test here that uses `sql`, which locks the database for a moment.
  it("also removes a file that was still being sent a second time, at a later clean-up", async ({ expect }) => {
    const { id } = await publish(origin, owner, file("one"))
    const target = await beginRevision(origin, owner, id, file("1234567890"))
    const slow = await slowUpload(origin, owner, target, text("a.txt", "1234567890"))
    await finish(origin, owner, target, file("1234567890"))
    await revise(origin, owner, id, file("three"))
    await remove(id, [2])
    await slow.finish()
    const key = `artifacts/${id}/2/a.txt`
    expect(await worker.hasStoredFile(key)).toBe(true)
    await worker.sql(`UPDATE revision_file_removal SET requested_at = 0 WHERE artifact_id = '${id}'`)
    await worker.runSchedule()
    expect(await worker.hasStoredFile(key)).toBe(false)
  })
})

it.concurrent("explains a removed revision to people, and gives anything else only the status", async ({ expect }) => {
  const { id } = await publish(origin, owner, file("one"))
  await revise(origin, owner, id, file("two"))
  await remove(id, [1])
  const page = await get(`/c/${id}@1/`, { accept: "text/html,*/*;q=0.8" })
  expect([page.status, page.headers.get("content-type")]).toEqual([410, "text/html; charset=utf-8"])
  expect(page.headers.get("cache-control")).toBe("no-store")
  expect(page.headers.get("content-security-policy")).not.toContain("allow-same-origin")
  const body = await page.text()
  expect(body).toContain("The owner removed revision 1")
  expect(body).toContain(`href="/a/${id}"`)
  const image = await get(`/c/${id}@1/a.png`, { accept: "image/avif,image/*,*/*;q=0.8" })
  expect([image.status, image.headers.get("content-type")?.split(";")[0]]).toEqual([410, "text/plain"])
})

it.concurrent("shows sizes and removes revisions only for the owner in a browser", async ({ expect }) => {
  const { id } = await publish(origin, owner, file("one"))
  await revise(origin, owner, id, file("two"))
  const { cli } = await connectCli(origin, owner)
  for (const headers of [{}, cli]) {
    await expect(remove(id, [1], headers)).rejects.toMatchObject({ _tag: "Unauthorized" })
    await expect(rpc(origin, headers, (client) => client.GetStorage())).rejects.toMatchObject({ _tag: "Unauthorized" })
  }
  expect(await read(`/c/${id}@1/`)).toBe("one")
})

it("also explains a revision that is removed while someone is opening it", async ({ expect }) => {
  const { id } = await publish(origin, owner, file("one"))
  await revise(origin, owner, id, file("two"))
  // What a request sees that found the revision just before the removal: it is listed, but its files are gone.
  await worker.sql(
    `UPDATE revision SET files = replace(files, 'a.txt', 'gone.txt') WHERE artifact_id = '${id}' AND number = 1`,
  )
  expect((await get(`/c/${id}@1/gone.txt`)).status).toBe(404)
  await worker.sql(`INSERT INTO removed_revision VALUES ('${id}', 1)`)
  expect((await get(`/c/${id}@1/gone.txt`)).status).toBe(410)
})
