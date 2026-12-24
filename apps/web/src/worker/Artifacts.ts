import type { ArtifactSummary } from "@artiflow/contract"
import {
  type Artifact,
  ArtifactFile,
  type ArtifactFilter,
  ArtifactId,
  ArtifactNotFound,
  type ArtifactPage,
  FilePath,
  PublishRejected,
  RevisionNumber,
  type Source,
  UploadIncomplete,
} from "@artiflow/contract"
import { D1Client } from "@effect/sql-d1"
import { Clock, Context, Effect, Layer, Schema } from "effect"
import type { SqlError } from "effect/sql"
import { Storage, type StorageError } from "./Storage.ts"

/** Cloudflare rejects larger request bodies on its Free and Pro plans, before they reach the Worker. */
export const MAX_FILE_BYTES = 100_000_000
const PAGE_SIZE = 50
/** After this long, an upload that never completed is abandoned, and no upload can still be running. */
const UPLOAD_LIMIT_MILLIS = 24 * 60 * 60 * 1000
const CLEAN_UP_BATCH = 100

export interface NewArtifact {
  readonly title: string
  readonly entry: FilePath | null
  readonly files: ReadonlyArray<ArtifactFile>
  readonly source: Source
  readonly tags: ReadonlyArray<string>
}

export interface Revision {
  readonly revision: RevisionNumber
  readonly entry: FilePath | null
  readonly files: ReadonlyArray<ArtifactFile>
}

type Failure = SqlError.SqlError | StorageError | Schema.SchemaError

const RevisionRow = Schema.Struct({
  title: Schema.String,
  number: RevisionNumber,
  entry: Schema.NullOr(FilePath),
  files: Schema.fromJsonString(Schema.Array(ArtifactFile)),
  created_at: Schema.Finite,
  published_at: Schema.NullOr(Schema.Finite),
})
const decodeRevisions = Schema.decodeUnknownEffect(Schema.Array(RevisionRow))

const SummaryRow = Schema.Struct({
  id: ArtifactId,
  title: Schema.String,
  revision: RevisionNumber,
  file_count: Schema.Int,
  total_size: Schema.Int,
  created_at: Schema.Finite,
  repository: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
  directory: Schema.NullOr(Schema.String),
  tags: Schema.fromJsonString(Schema.Array(Schema.String)),
})
const decodeSummaries = Schema.decodeUnknownEffect(Schema.Array(SummaryRow))
const decodeIds = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ id: ArtifactId })))
const encodeFiles = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(ArtifactFile)))

const toArtifact = (id: ArtifactId, row: typeof RevisionRow.Type): Artifact => ({
  id,
  title: row.title,
  revision: row.number,
  entry: row.entry,
  files: row.files,
  createdAt: row.created_at,
})

const toSummary = (row: typeof SummaryRow.Type): ArtifactSummary => ({
  id: row.id,
  title: row.title,
  revision: row.revision,
  fileCount: row.file_count,
  totalSize: row.total_size,
  createdAt: row.created_at,
  source: {
    ...(row.repository === null ? {} : { repository: row.repository }),
    ...(row.branch === null ? {} : { branch: row.branch }),
    ...(row.directory === null ? {} : { directory: row.directory }),
  },
  tags: row.tags,
})

const ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

/** 24 characters from an alphabet of 62 give about 142 random bits. */
const randomArtifactId = Effect.sync(() => {
  let id = ""
  while (id.length < 24) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // Bytes from 248 up would make the first letters of the alphabet more likely.
      if (byte < 248 && id.length < 24) id += ID_ALPHABET[byte % 62]
    }
  }
  return ArtifactId.make(id)
})

const parseCursor = (cursor: string | null) => {
  const match = cursor === null ? null : /^(\d+)\.([0-9A-Za-z]{24})$/.exec(cursor)
  return match === null ? undefined : { createdAt: Number(match[1]), id: match[2] }
}

const findProblem = (artifact: NewArtifact, maxFiles: number): string | undefined => {
  if (artifact.files.length === 0) return "An artifact needs at least one file"
  if (artifact.files.length > maxFiles) {
    return `This artifact has ${artifact.files.length} files, but this Artiflow allows ${maxFiles}`
  }
  const paths = new Set(artifact.files.map((file) => file.path))
  if (paths.size !== artifact.files.length) return "Two files have the same path"
  const tooLarge = artifact.files.find((file) => file.size > MAX_FILE_BYTES)
  if (tooLarge !== undefined) return `${tooLarge.path} is larger than ${MAX_FILE_BYTES / 1_000_000} MB`
  if (artifact.entry !== null && !paths.has(artifact.entry))
    return `The entry ${artifact.entry} is not one of the files`
  return undefined
}

export class Artifacts extends Context.Service<
  Artifacts,
  {
    readonly begin: (
      artifact: NewArtifact,
    ) => Effect.Effect<{ readonly id: ArtifactId; readonly revision: RevisionNumber }, PublishRejected | Failure>
    /** A file that was declared for a revision that is still being published. */
    readonly expectedFile: (
      id: ArtifactId,
      revision: RevisionNumber,
      path: FilePath,
    ) => Effect.Effect<ArtifactFile, ArtifactNotFound | Failure>
    readonly complete: (
      id: ArtifactId,
      revision: RevisionNumber,
    ) => Effect.Effect<Artifact, ArtifactNotFound | UploadIncomplete | Failure>
    /** The published artifact at its latest revision, or at the given one. */
    readonly get: (id: ArtifactId, revision?: RevisionNumber) => Effect.Effect<Artifact, ArtifactNotFound | Failure>
    readonly list: (filter: ArtifactFilter, cursor: string | null) => Effect.Effect<typeof ArtifactPage.Type, Failure>
    readonly remove: (id: ArtifactId) => Effect.Effect<void, ArtifactNotFound | Failure>
    /** Removes uploads that were never completed, and files that deleted artifacts left behind. */
    readonly cleanUp: Effect.Effect<void, Failure>
  }
>()("@artiflow/web/Artifacts") {
  static readonly layer = (options: { readonly maxFiles: number }) =>
    Layer.effect(
      Artifacts,
      Effect.gen(function* () {
        const sql = yield* D1Client.D1Client
        const storage = yield* Storage

        const findRevision = Effect.fnUntraced(function* (id: ArtifactId, revision: RevisionNumber | undefined) {
          const rows = yield* sql`
            SELECT a.title, r.number, r.entry, r.files, r.created_at, r.published_at
            FROM artifact a JOIN revision r ON r.artifact_id = a.id
            WHERE a.id = ${id} AND r.number = ${revision === undefined ? sql.literal("a.current_revision") : sql`${revision}`}`
          const [row] = yield* decodeRevisions(rows)
          return row === undefined ? yield* new ArtifactNotFound({ id }) : row
        })

        const begin = Effect.fn("Artifacts.begin")(function* (artifact: NewArtifact) {
          const problem = findProblem(artifact, options.maxFiles)
          if (problem !== undefined) return yield* new PublishRejected({ reason: problem })
          const id = yield* randomArtifactId
          const revision = RevisionNumber.make(1)
          const now = yield* Clock.currentTimeMillis
          const files = yield* encodeFiles(artifact.files)
          const { source } = artifact
          yield* sql.batch([
            sql`INSERT INTO artifact ${sql.insert({
              id,
              title: artifact.title,
              repository: source.repository ?? null,
              branch: source.branch ?? null,
              directory: source.directory ?? null,
              created_at: now,
            })}`,
            sql`INSERT INTO revision ${sql.insert({
              artifact_id: id,
              number: revision,
              entry: artifact.entry,
              files,
              file_count: artifact.files.length,
              total_size: artifact.files.reduce((total, file) => total + file.size, 0),
              created_at: now,
            })}`,
            ...[...new Set(artifact.tags)].map(
              (tag) => sql`INSERT INTO artifact_tag ${sql.insert({ artifact_id: id, tag })}`,
            ),
          ])
          return { id, revision }
        })

        const expectedFile = Effect.fn("Artifacts.expectedFile")(function* (
          id: ArtifactId,
          revision: RevisionNumber,
          path: FilePath,
        ) {
          const row = yield* findRevision(id, revision)
          const file = row.published_at === null ? row.files.find((candidate) => candidate.path === path) : undefined
          return file === undefined ? yield* new ArtifactNotFound({ id }) : file
        })

        const complete = Effect.fn("Artifacts.complete")(function* (id: ArtifactId, revision: RevisionNumber) {
          const row = yield* findRevision(id, revision)
          // Completing twice is harmless, so a client can retry when it missed the first answer.
          if (row.published_at !== null) return toArtifact(id, row)
          const sizes = yield* storage.sizes(id, revision)
          const missing = row.files.filter((file) => sizes.get(file.path) !== file.size).map((file) => file.path)
          if (missing.length > 0) return yield* new UploadIncomplete({ missing })
          const now = yield* Clock.currentTimeMillis
          const [, published] = yield* sql.batch([
            sql`UPDATE revision SET published_at = ${now} WHERE artifact_id = ${id} AND number = ${revision}`,
            sql`UPDATE artifact SET current_revision = ${revision} WHERE id = ${id} RETURNING id`,
          ])
          // The artifact can have been deleted since it was read.
          if (published.length === 0) return yield* new ArtifactNotFound({ id })
          return toArtifact(id, row)
        })

        const get = Effect.fn("Artifacts.get")(function* (id: ArtifactId, revision?: RevisionNumber) {
          const row = yield* findRevision(id, revision)
          return row.published_at === null ? yield* new ArtifactNotFound({ id }) : toArtifact(id, row)
        })

        const list = Effect.fn("Artifacts.list")(function* (filter: ArtifactFilter, cursor: string | null) {
          const after = parseCursor(cursor)
          const conditions = [
            sql`a.current_revision IS NOT NULL`,
            // D1 limits LIKE patterns to 50 bytes, so search uses instr.
            ...(filter.search === undefined ? [] : [sql`instr(lower(a.title), lower(${filter.search})) > 0`]),
            ...(filter.repository === undefined ? [] : [sql`a.repository = ${filter.repository}`]),
            ...(filter.branch === undefined ? [] : [sql`a.branch = ${filter.branch}`]),
            ...(filter.directory === undefined ? [] : [sql`a.directory = ${filter.directory}`]),
            ...(filter.tag === undefined
              ? []
              : [sql`EXISTS (SELECT 1 FROM artifact_tag t WHERE t.artifact_id = a.id AND t.tag = ${filter.tag})`]),
            ...(after === undefined ? [] : [sql`(a.created_at, a.id) < (${after.createdAt}, ${after.id})`]),
          ]
          const rows = yield* sql`
            SELECT a.id, a.title, r.number AS revision, r.file_count, r.total_size, a.created_at,
              a.repository, a.branch, a.directory,
              (SELECT json_group_array(t.tag) FROM artifact_tag t WHERE t.artifact_id = a.id) AS tags
            FROM artifact a JOIN revision r ON r.artifact_id = a.id AND r.number = a.current_revision
            WHERE ${sql.and(conditions)}
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT ${PAGE_SIZE + 1}`
          const artifacts = (yield* decodeSummaries(rows)).map(toSummary)
          const page = artifacts.slice(0, PAGE_SIZE)
          const last = page.at(-1)
          const hasMore = artifacts.length > PAGE_SIZE && last !== undefined
          return { artifacts: page, nextCursor: hasMore ? `${last.createdAt}.${last.id}` : null }
        })

        // Deleting the artifact row also deletes its revisions and tags, so the links stop working at once. The request to
        // remove the files stays for a day, because an upload that is still running can store one more file.
        const remove = Effect.fn("Artifacts.remove")(function* (id: ArtifactId) {
          const now = yield* Clock.currentTimeMillis
          const [, deleted] = yield* sql.batch([
            sql`INSERT OR IGNORE INTO file_removal (artifact_id, requested_at) SELECT id, ${now} FROM artifact WHERE id = ${id}`,
            sql`DELETE FROM artifact WHERE id = ${id} RETURNING id`,
          ])
          if (deleted.length === 0) return yield* new ArtifactNotFound({ id })
          yield* storage
            .removeArtifact(id)
            .pipe(Effect.catch((error) => Effect.logWarning("A later clean-up will remove the files", error)))
        })

        const cleanUp = Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const limit = now - UPLOAD_LIMIT_MILLIS
          // Both statements check that the artifact is unpublished, so completing one at the same moment is safe: either it
          // is published and stays, or it is gone and completing it fails. The files go a day later, because an upload
          // that was accepted before this moment can still be running.
          const abandoned = sql`
            SELECT id FROM artifact WHERE current_revision IS NULL AND created_at < ${limit}
            ORDER BY created_at LIMIT ${CLEAN_UP_BATCH}`
          yield* sql.batch([
            sql`INSERT OR IGNORE INTO file_removal (artifact_id, requested_at) SELECT id, ${now} FROM (${abandoned})`,
            sql`DELETE FROM artifact WHERE id IN (${abandoned})`,
          ])
          const due = yield* sql`
            SELECT artifact_id AS id FROM file_removal WHERE requested_at < ${limit}
            ORDER BY requested_at LIMIT ${CLEAN_UP_BATCH}`
          yield* Effect.forEach(
            yield* decodeIds(due),
            ({ id }) =>
              storage.removeArtifact(id).pipe(
                Effect.andThen(sql`DELETE FROM file_removal WHERE artifact_id = ${id}`),
                // One failure must not keep the others waiting. The request stays, so the next run tries again.
                Effect.catch((error) => Effect.logWarning("Files could not be removed yet", error)),
              ),
            { discard: true },
          )
        }).pipe(Effect.withSpan("Artifacts.cleanUp"))

        return Artifacts.of({ begin, expectedFile, complete, get, list, remove, cleanUp })
      }),
    )
}
