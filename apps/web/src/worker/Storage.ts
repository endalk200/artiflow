import type { R2Bucket, R2Objects } from "@cloudflare/workers-types"
import type { ArtifactFile, ArtifactId, FilePath, RevisionNumber } from "@artiflow/contract"
import { Context, Effect, Layer, Schema } from "effect"

export class StorageError extends Schema.TaggedError<StorageError, { readonly brand: unique symbol }>()(
  "StorageError",
  { operation: Schema.String, cause: Schema.Defect() },
) {}

const attempt = <A>(operation: string, run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new StorageError({ operation, cause }) })

const artifactPrefix = (id: ArtifactId) => `artifacts/${id}/`
const revisionPrefix = (id: ArtifactId, revision: RevisionNumber) => `${artifactPrefix(id)}${revision}/`

export interface FileAddress {
  readonly id: ArtifactId
  readonly revision: RevisionNumber
  readonly path: FilePath
}

/** Part of a file. */
export interface ByteRange {
  readonly offset: number
  readonly length: number
}

const keyOf = (address: FileAddress) => `${revisionPrefix(address.id, address.revision)}${address.path}`

const listAll = async (bucket: R2Bucket, prefix: string) => {
  const objects: Array<{ readonly key: string; readonly size: number }> = []
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix, ...(cursor === undefined ? {} : { cursor }) })
    objects.push(...page.objects)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)
  return objects
}

/** The files of every revision, kept in R2. Only `Artifacts` uses it, because it does not know which files belong. */
export class Storage extends Context.Service<
  Storage,
  {
    /** Stores a file once. When the file is already there it stays as it is, because a revision never changes. */
    readonly put: (
      address: FileAddress,
      file: ArtifactFile,
      body: ReadableStream | null,
    ) => Effect.Effect<void, StorageError>
    readonly get: (
      address: FileAddress,
      range: ByteRange | undefined,
    ) => Effect.Effect<ReadableStream | null, StorageError>
    /** The size of every stored file in a revision, by path. */
    readonly sizes: (id: ArtifactId, revision: RevisionNumber) => Effect.Effect<Map<string, number>, StorageError>
    /** Removes the files of a whole artifact, or of one of its revisions. */
    readonly remove: (id: ArtifactId, revision?: RevisionNumber) => Effect.Effect<void, StorageError>
  }
>()("@artiflow/web/Storage") {
  static readonly layer = (bucket: R2Bucket) =>
    Layer.sync(Storage, () => {
      return Storage.of({
        put: (address, file, body) =>
          attempt("put", () =>
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- DOM and Workers name the same stream differently
            bucket.put(keyOf(address), (body ?? new Uint8Array()) as never, {
              httpMetadata: { contentType: file.contentType },
              onlyIf: { etagDoesNotMatch: "*" },
            }),
          ).pipe(Effect.asVoid, Effect.withSpan("Storage.put")),
        get: (address, range) =>
          attempt("get", async () => {
            const object = await bucket.get(keyOf(address), range === undefined ? {} : { range })
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- DOM and Workers name the same stream differently
            return object === null ? null : (object.body as unknown as ReadableStream)
          }).pipe(Effect.withSpan("Storage.get")),
        sizes: (id, revision) =>
          attempt("list", async () => {
            const prefix = revisionPrefix(id, revision)
            return new Map(
              (await listAll(bucket, prefix)).map((object) => [object.key.slice(prefix.length), object.size]),
            )
          }).pipe(Effect.withSpan("Storage.sizes")),
        remove: (id, revision) =>
          attempt("delete", async () => {
            const prefix = revision === undefined ? artifactPrefix(id) : revisionPrefix(id, revision)
            // R2 lists and deletes at most 1000 objects per call. Each page is deleted before the next one is listed, so
            // that an attempt that is cut short still leaves less for the next one.
            let page: R2Objects
            do {
              page = await bucket.list({ prefix })
              if (page.objects.length > 0) await bucket.delete(page.objects.map((object) => object.key))
            } while (page.truncated)
          }).pipe(Effect.withSpan("Storage.remove")),
      })
    })
}
