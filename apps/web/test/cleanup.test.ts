import { afterAll, beforeAll, describe, it } from "vitest"
import {
  beginRevision,
  describeFiles,
  publish,
  revise,
  requestDeviceCode,
  rpc,
  signIn,
  slowUpload,
  upload,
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
const begin = (files: ReadonlyArray<TestFile>, entry: string | null = null) =>
  rpc(origin, owner, (client) =>
    client.BeginPublish({ title: "T", entry: entry as never, files: describeFiles(files), source: {}, tags: [] }),
  )

// These wait for Wrangler to read the stored files, and each uses its own artifacts, so they run side by side.
describe("deleting an artifact", () => {
  it.concurrent("removes the stored files", async ({ expect }) => {
    const { id } = await publish(origin, owner, [text("a.txt")])
    expect(await worker.hasStoredFile(`artifacts/${id}/1/a.txt`)).toBe(true)
    await rpc(origin, owner, (client) => client.DeleteArtifact({ id }))
    expect(await worker.hasStoredFile(`artifacts/${id}/1/a.txt`)).toBe(false)
  })

  it.concurrent("also removes a file whose upload was still running, at a later clean-up", async ({ expect }) => {
    const target = await begin([text("a.txt", "1234567890")])
    const slow = await slowUpload(origin, owner, target, text("a.txt", "1234567890"))
    await rpc(origin, owner, (client) => client.DeleteArtifact({ id: target.id }))
    await slow.finish()
    const key = `artifacts/${target.id}/1/a.txt`
    expect(await worker.hasStoredFile(key)).toBe(true)
    await worker.sql(`UPDATE file_removal SET requested_at = 0 WHERE artifact_id = '${target.id}'`)
    await worker.runSchedule()
    expect(await worker.hasStoredFile(key)).toBe(false)
  })
})

describe("the scheduled clean-up", () => {
  it.concurrent("removes uploads that were abandoned a day ago, and nothing else", async ({ expect }) => {
    const published = await publish(origin, owner, [text("a.txt")])
    const abandoned = await begin([text("a.txt"), text("late.txt")])
    const recent = await begin([text("a.txt")])
    await upload(origin, owner, abandoned, text("a.txt"))
    await upload(origin, owner, recent, text("a.txt"))
    const late = await slowUpload(origin, owner, abandoned, text("late.txt"))
    const twoDaysAgo = Date.now() - 2 * 86_400_000
    await worker.sql(
      `UPDATE artifact SET created_at = ${twoDaysAgo} WHERE id IN ('${abandoned.id}', '${published.id}')`,
    )

    await worker.runSchedule()
    await late.finish()
    await expect(rpc(origin, owner, (client) => client.CompletePublish(abandoned))).rejects.toMatchObject({
      _tag: "ArtifactNotFound",
    })
    await expect(rpc(origin, owner, (client) => client.CompletePublish(recent))).resolves.toBeDefined()
    expect((await fetch(`${origin}/c/${published.id}/`)).status).toBe(200)

    // A day later, no upload can be running any more.
    await worker.sql(`UPDATE file_removal SET requested_at = 0 WHERE artifact_id = '${abandoned.id}'`)
    await worker.runSchedule()
    const stored = [abandoned, recent].flatMap(({ id }) => [`artifacts/${id}/1/a.txt`, `artifacts/${id}/1/late.txt`])
    expect(await Promise.all(stored.map(worker.hasStoredFile))).toEqual([false, false, true, false])
  })
})

it.concurrent("the scheduled clean-up removes abandoned revisions, and never reuses their numbers", async ({
  expect,
}) => {
  const { id } = await publish(origin, owner, [text("a.txt", "one")])
  const abandoned = await beginRevision(origin, owner, id, [text("a.txt", "two"), text("late.txt")])
  await upload(origin, owner, abandoned, text("a.txt", "two"))
  const late = await slowUpload(origin, owner, abandoned, text("late.txt"))
  await worker.sql(`UPDATE revision SET created_at = 0 WHERE artifact_id = '${id}'`)

  await worker.runSchedule()
  expect(await late.finish()).toBe(204)
  await expect(rpc(origin, owner, (client) => client.CompletePublish(abandoned))).rejects.toMatchObject({
    _tag: "ArtifactNotFound",
  })
  const files = ["1/a.txt", "2/a.txt", "2/late.txt", "3/a.txt"].map((path) => `artifacts/${id}/${path}`)
  const stored = () => Promise.all(files.map(worker.hasStoredFile))
  expect(await stored()).toEqual([true, true, true, false])
  // The next revision must not find the files that the abandoned one left behind.
  expect(await revise(origin, owner, id, [text("a.txt", "new")])).toMatchObject({ revision: 3 })
  expect(await (await fetch(`${origin}/c/${id}/`)).text()).toBe("new")

  // A day later, no upload can be running any more.
  await worker.sql(`UPDATE revision_file_removal SET requested_at = 0 WHERE artifact_id = '${id}'`)
  await worker.runSchedule()
  expect(await stored()).toEqual([true, false, false, true])
  expect(await worker.sql(`SELECT * FROM revision_file_removal`)).toMatchObject([{ results: [] }])
})

it.concurrent("the scheduled clean-up removes expired device codes and sessions", async ({ expect }) => {
  await requestDeviceCode(origin, "forgotten")
  await worker.sql(`UPDATE deviceCode SET expiresAt = '2020-01-01T00:00:00.000Z'`)
  await worker.sql(
    `INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId, kind)
     SELECT 'old', '2020-01-01T00:00:00.000Z', 'old', '2019-01-01', '2019-01-01', id, 'cli' FROM user`,
  )
  await worker.runSchedule()
  expect(await worker.sql("SELECT id FROM deviceCode")).toMatchObject([{ results: [] }])
  expect(await worker.sql("SELECT id FROM session WHERE id = 'old'")).toMatchObject([{ results: [] }])
  expect(await worker.sql("SELECT kind FROM session")).toMatchObject([{ results: [{ kind: "browser" }] }])
})
