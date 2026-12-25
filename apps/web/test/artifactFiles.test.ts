import { Buffer } from "node:buffer"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { type FilePath, RevisionNumber } from "@artiflow/contract"
import type { D1Database, R2Bucket, R2GetOptions, R2ListOptions, R2PutOptions } from "@cloudflare/workers-types"
import { D1Client } from "@effect/sql-d1"
import { type Effect, Layer, ManagedRuntime } from "effect"
import { afterAll, beforeAll, expect, it } from "vitest"
import { getPlatformProxy } from "wrangler"
import { Artifacts } from "../src/worker/Artifacts.ts"
import { describeFiles } from "./api.ts"
import { createState, webRoot } from "./startWorker.ts"

/** Outside a Worker, R2 does not know the length of a stream and refuses it, so this reads each file before storing it. */
const withoutStreams = (bucket: R2Bucket) =>
  ({
    put: async (key: string, body: ReadableStream, options?: R2PutOptions) =>
      bucket.put(key, await new Response(body).arrayBuffer(), options),
    get: (key: string, options?: R2GetOptions) => bucket.get(key, options),
    list: (options?: R2ListOptions) => bucket.list(options),
    delete: (keys: string | Array<string>) => bucket.delete(keys),
  }) as unknown as R2Bucket

// These use Artifacts itself on a real local database and file store, without a Worker, a request or a login.
const open = async () => {
  const state = await createState()
  const { env, dispose } = await getPlatformProxy<{ DB: D1Database; FILES: R2Bucket }>({
    configPath: join(webRoot, "wrangler.jsonc"),
    persist: { path: join(state, "v3") },
  })
  const runtime = ManagedRuntime.make(
    Artifacts.layer({ files: withoutStreams(env.FILES), maxFiles: 5 }).pipe(
      Layer.provide(D1Client.layer({ db: env.DB })),
    ),
  )
  const close = async () => {
    await runtime.dispose()
    await dispose()
    await rm(state, { recursive: true, force: true })
  }
  return { runtime, close }
}

let opened: Awaited<ReturnType<typeof open>>
beforeAll(async () => {
  opened = await open()
})
afterAll(() => opened?.close())

const run = <A, E>(use: (artifacts: Artifacts["Service"]) => Effect.Effect<A, E>) =>
  opened.runtime.runPromise(Artifacts.use(use))

const path = (name: string) => name as FilePath
const incoming = (body: string) => ({ size: Buffer.byteLength(body), body: new Response(body).body })
const declare = (files: Record<string, string>) =>
  describeFiles(Object.entries(files).map(([name, body]) => ({ path: name, contentType: "text/plain", body })))

const begin = (files: Record<string, string>) =>
  run((artifacts) => artifacts.begin({ title: "T", entry: null, files: declare(files), source: {}, tags: [] }))
type Target = Awaited<ReturnType<typeof begin>>

const receive = (target: Target, name: string, body: string) =>
  run((artifacts) => artifacts.receive({ ...target, path: path(name) }, incoming(body)))
const complete = ({ id, revision }: Target) => run((artifacts) => artifacts.complete(id, revision))
const finish = async (target: Target, files: Record<string, string>) => {
  for (const [name, body] of Object.entries(files)) await receive(target, name, body)
  return complete(target)
}
const publish = async (files: Record<string, string>) => finish(await begin(files), files)

const textOf = (body: ReadableStream) => new Response(body).text()
const notFound = { _tag: "ArtifactNotFound" }

it("gives back what it received, whole or in part", async () => {
  const { id } = await publish({ "folder/a b.txt": "0123456789", "empty.txt": "", "accent.txt": "é" })
  const { artifact, read } = await run((artifacts) => artifacts.open(id))
  expect(artifact.files.map((file) => file.path)).toEqual(["folder/a b.txt", "empty.txt", "accent.txt"])
  expect(await textOf(await run(() => read(path("folder/a b.txt"))))).toBe("0123456789")
  expect(await textOf(await run(() => read(path("folder/a b.txt"), { offset: 2, length: 3 })))).toBe("234")
  expect(await textOf(await run(() => read(path("empty.txt"))))).toBe("")
  expect(await textOf(await run(() => read(path("accent.txt"))))).toBe("é")
  await expect(run(() => read(path("other.txt")))).rejects.toMatchObject(notFound)
})

it("stores only a declared file of the declared size", async () => {
  const target = await begin({ "a.txt": "one" })
  await expect(receive(target, "b.txt", "one")).rejects.toMatchObject(notFound)
  await expect(receive({ ...target, revision: RevisionNumber.make(2) }, "a.txt", "one")).rejects.toMatchObject(notFound)
  await expect(receive(target, "a.txt", "longer")).rejects.toMatchObject({ _tag: "WrongFileSize", expected: 3 })
  await expect(complete(target)).rejects.toMatchObject({ _tag: "UploadIncomplete", missing: ["a.txt"] })
  // Nothing was stored for the refused file, because its first content would have stayed.
  await receive(target, "a.txt", "one")
  await expect(complete(target)).resolves.toMatchObject(target)
})

it("keeps the first content of a file, and takes no more once the revision is published", async () => {
  const target = await begin({ "a.txt": "one" })
  await receive(target, "a.txt", "one")
  await receive(target, "a.txt", "two")
  await complete(target)
  await expect(receive(target, "a.txt", "two")).rejects.toMatchObject(notFound)
  const { read } = await run((artifacts) => artifacts.open(target.id))
  expect(await textOf(await run(() => read(path("a.txt"))))).toBe("one")
})

it("opens only what is published, and keeps to the revision that it opened", async () => {
  const unfinished = await begin({ "a.txt": "one" })
  await expect(run((artifacts) => artifacts.open(unfinished.id))).rejects.toMatchObject(notFound)

  const { id } = await publish({ "a.txt": "one" })
  const before = await run((artifacts) => artifacts.open(id))
  const files = { "a.txt": "two" }
  const next = await run((artifacts) => artifacts.beginRevision(id, { entry: null, files: declare(files), tags: [] }))
  await expect(run((artifacts) => artifacts.open(id, next.revision))).rejects.toMatchObject(notFound)
  await finish(next, files)

  const latest = await run((artifacts) => artifacts.open(id))
  expect(await textOf(await run(() => before.read(path("a.txt"))))).toBe("one")
  expect(await textOf(await run(() => latest.read(path("a.txt"))))).toBe("two")

  await run((artifacts) => artifacts.remove(id))
  await expect(run(() => latest.read(path("a.txt")))).rejects.toMatchObject(notFound)
})
