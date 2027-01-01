import type { ArtifactChanges, ArtifactCounts, ArtifactSummary, StoredArtifact } from "@artiflow/contract"
import {
  type Artifact,
  ArtifactFile,
  type ArtifactFilter,
  ArtifactId,
  ArtifactNotFound,
  type ArtifactPage,
  FilePath,
  PublishRejected,
  RevisionInUse,
  RevisionNumber,
  type Source,
  UploadIncomplete,
} from "@artiflow/contract"
import type { R2Bucket } from "@cloudflare/workers-types"
import { D1Client } from "@effect/sql-d1"
import { Clock, Context, Effect, Layer, Schema } from "effect"
import type { SqlError } from "effect/sql"
import { type ByteRange, type FileAddress, Storage, type StorageError } from "./Storage.ts"

/** Cloudflare rejects larger request bodies on its Free and Pro plans, before they reach the Worker. */
export const MAX_FILE_BYTES = 100_000_000
const PAGE_SIZE = 50
/** After this long, an upload that never completed is abandoned, and no upload can still be running. */
const UPLOAD_LIMIT_MILLIS = 24 * 60 * 60 * 1000
const CLEAN_UP_BATCH = 100

interface Content {
  readonly entry: FilePath | null
  readonly files: ReadonlyArray<ArtifactFile>
}

export interface NewArtifact extends Content {
  readonly title: string
  readonly source: Source
  readonly tags: ReadonlyArray<string>
}

export interface NewRevision extends Content {
  /** Replaces the title of the artifact. */
  readonly title?: string
  /** Added to the tags that the artifact has. */
  readonly tags: ReadonlyArray<string>
}

/** A revision that has a number, and waits for its files. */
interface Begun {
  readonly id: ArtifactId
  readonly revision: RevisionNumber
}

/** A file on its way in. */
export interface IncomingFile {
  /** The number of bytes that the sender announced, which is known before the body arrives. */
  readonly size: number
  readonly body: ReadableStream | null
}

/** The file that is arriving does not have the size that was declared for it. */
export class WrongFileSize extends Schema.TaggedError<WrongFileSize, { readonly brand: unique symbol }>()(
  "WrongFileSize",
  { expected: Schema.Int },
) {
  override get message() {
    return `Expected exactly ${this.expected} bytes`
  }
}

/** The owner removed this revision, while its artifact is still published. */
export class RevisionRemoved extends Schema.TaggedError<RevisionRemoved, { readonly brand: unique symbol }>()(
  "RevisionRemoved",
  { revision: RevisionNumber },
) {
  override get message() {
    return `Revision ${this.revision} was removed`
  }
}

/** One published revision, and a way to read its files. */
export interface OpenArtifact {
  readonly artifact: Artifact
  /**
   * The content of one of its files. This fails when the file is not there, such as after the artifact was deleted. Only
   * `open` finds out for sure whether it was deleted or removed, because the files can stay for a while.
   */
  readonly read: (
    path: FilePath,
    range?: ByteRange,
  ) => Effect.Effect<ReadableStream, ArtifactNotFound | RevisionRemoved | Failure>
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
const decodeNumbers = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ id: ArtifactId, number: RevisionNumber })),
)
const decodeTitles = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ title: Schema.String })))
const decodeTotals = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ count: Schema.Int })))
const decodeCounts = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ value: Schema.NullOr(Schema.String), count: Schema.Int })),
)
const StoredRow = Schema.Struct({
  id: ArtifactId,
  title: Schema.String,
  repository: Schema.NullOr(Schema.String),
  tags: Schema.fromJsonString(Schema.Array(Schema.String)),
  revisions: Schema.fromJsonString(
    Schema.NonEmptyArray(Schema.Struct({ number: RevisionNumber, size: Schema.Int, createdAt: Schema.Finite })),
  ),
  removedRevisions: Schema.Int,
})
const decodeStored = Schema.decodeUnknownEffect(Schema.Array(StoredRow))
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

const findProblem = (artifact: Content, maxFiles: number): string | undefined => {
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
    readonly begin: (artifact: NewArtifact) => Effect.Effect<Begun, PublishRejected | Failure>
    /** Begins a revision of a published artifact. The artifact stays as it is until the revision is complete. */
    readonly beginRevision: (
      id: ArtifactId,
      revision: NewRevision,
    ) => Effect.Effect<Begun, ArtifactNotFound | PublishRejected | Failure>
    /**
     * Stores a file that was declared for a revision that is still being published. The first content that arrives for a
     * file stays, so a client can send it again, and nothing can change a published revision.
     */
    readonly receive: (
      address: FileAddress,
      file: IncomingFile,
    ) => Effect.Effect<void, ArtifactNotFound | WrongFileSize | Failure>
    readonly complete: (
      id: ArtifactId,
      revision: RevisionNumber,
    ) => Effect.Effect<Artifact, ArtifactNotFound | UploadIncomplete | Failure>
    /** The published artifact at its latest revision. */
    readonly get: (id: ArtifactId) => Effect.Effect<Artifact, ArtifactNotFound | Failure>
    /** Opens the published artifact at its latest revision, or at the given one. */
    readonly open: (
      id: ArtifactId,
      revision?: RevisionNumber,
    ) => Effect.Effect<OpenArtifact, ArtifactNotFound | RevisionRemoved | Failure>
    readonly list: (filter: ArtifactFilter, cursor: string | null) => Effect.Effect<typeof ArtifactPage.Type, Failure>
    /** Counts what a filter matches, and what it would match with each other repository or tag. */
    readonly count: (filter: ArtifactFilter) => Effect.Effect<ArtifactCounts, Failure>
    /** Changes the details of all the artifacts at once. Those that no longer exist are left out. */
    readonly edit: (ids: ReadonlyArray<ArtifactId>, changes: ArtifactChanges) => Effect.Effect<void, Failure>
    readonly remove: (id: ArtifactId) => Effect.Effect<void, ArtifactNotFound | Failure>
    /** The size of every published revision of every published artifact. */
    readonly stored: Effect.Effect<ReadonlyArray<StoredArtifact>, Failure>
    /**
     * Removes earlier revisions for good, all of them or none, while the artifact and its other revisions stay. Numbers
     * that are not published revisions any more are left out.
     */
    readonly removeRevisions: (
      id: ArtifactId,
      revisions: ReadonlyArray<RevisionNumber>,
    ) => Effect.Effect<void, ArtifactNotFound | RevisionInUse | Failure>
    /** Removes artifacts and revisions that were never completed, and files that nothing refers to any more. */
    readonly cleanUp: Effect.Effect<void, Failure>
  }
>()("@artiflow/web/Artifacts") {
  static readonly layer = (options: { readonly files: R2Bucket; readonly maxFiles: number }) =>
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

        const beginRevision = Effect.fn("Artifacts.beginRevision")(function* (id: ArtifactId, revision: NewRevision) {
          const problem = findProblem(revision, options.maxFiles)
          if (problem !== undefined) return yield* new PublishRejected({ reason: problem })
          const now = yield* Clock.currentTimeMillis
          const files = yield* encodeFiles(revision.files)
          const totalSize = revision.files.reduce((total, file) => total + file.size, 0)
          const [, begun] = yield* sql.batch([
            sql`UPDATE artifact SET last_revision = last_revision + 1 WHERE id = ${id} AND current_revision IS NOT NULL`,
            sql`
              INSERT INTO revision
                (artifact_id, number, entry, files, file_count, total_size, created_at, new_title, new_tags)
              SELECT id, last_revision, ${revision.entry}, ${files}, ${revision.files.length}, ${totalSize}, ${now},
                ${revision.title ?? null}, ${JSON.stringify(revision.tags)}
              FROM artifact WHERE id = ${id} AND current_revision IS NOT NULL
              RETURNING artifact_id AS id, number`,
          ])
          const [row] = yield* decodeNumbers(begun)
          return row === undefined ? yield* new ArtifactNotFound({ id }) : { id, revision: row.number }
        })

        const receive = Effect.fn("Artifacts.receive")(function* (address: FileAddress, incoming: IncomingFile) {
          const { id, revision, path } = address
          const row = yield* findRevision(id, revision)
          const file = row.published_at === null ? row.files.find((candidate) => candidate.path === path) : undefined
          if (file === undefined) return yield* new ArtifactNotFound({ id })
          if (incoming.size !== file.size) return yield* new WrongFileSize({ expected: file.size })
          yield* storage.put(address, file, incoming.body)
        })

        const complete = Effect.fn("Artifacts.complete")(function* (id: ArtifactId, revision: RevisionNumber) {
          const row = yield* findRevision(id, revision)
          // Completing twice is harmless, so a client can retry when it missed the first answer.
          if (row.published_at !== null) return toArtifact(id, row)
          const sizes = yield* storage.sizes(id, revision)
          const missing = row.files.filter((file) => sizes.get(file.path) !== file.size).map((file) => file.path)
          if (missing.length > 0) return yield* new UploadIncomplete({ missing })
          const now = yield* Clock.currentTimeMillis
          const itself = sql`artifact_id = ${id} AND number = ${revision}`
          const [published] = yield* sql.batch([
            // A revision with a higher number can already be published. It stays the latest one and keeps its title.
            sql`
              UPDATE artifact SET
                title = CASE WHEN current_revision > ${revision} THEN title
                  ELSE coalesce((SELECT new_title FROM revision WHERE ${itself}), title) END,
                current_revision = max(coalesce(current_revision, 0), ${revision})
              WHERE id = ${id} AND EXISTS (SELECT 1 FROM revision WHERE ${itself})
              RETURNING title`,
            sql`
              INSERT OR IGNORE INTO artifact_tag (artifact_id, tag)
              SELECT artifact_id, value FROM revision, json_each(new_tags) WHERE ${itself}`,
            sql`UPDATE revision SET published_at = ${now} WHERE ${itself}`,
          ])
          // The artifact or this revision can have been removed since it was read.
          const [artifact] = yield* decodeTitles(published)
          return artifact === undefined ? yield* new ArtifactNotFound({ id }) : toArtifact(id, { ...row, ...artifact })
        })

        const findPublished = Effect.fnUntraced(function* (id: ArtifactId, revision?: RevisionNumber) {
          const row = yield* findRevision(id, revision)
          return row.published_at === null ? yield* new ArtifactNotFound({ id }) : toArtifact(id, row)
        })

        const get = Effect.fn("Artifacts.get")((id: ArtifactId) => findPublished(id))

        /** Tells a revision that the owner removed from one that never was. */
        const explainMissing = Effect.fnUntraced(function* (
          notFound: ArtifactNotFound,
          revision: RevisionNumber | undefined,
        ) {
          if (revision === undefined) return yield* notFound
          const removed = yield* sql`
            SELECT 1 FROM removed_revision WHERE artifact_id = ${notFound.id} AND number = ${revision}`
          return yield* removed.length === 0 ? notFound : new RevisionRemoved({ revision })
        })

        const open = Effect.fn("Artifacts.open")(function* (id: ArtifactId, revision?: RevisionNumber) {
          const artifact = yield* findPublished(id, revision).pipe(
            Effect.catchTag("ArtifactNotFound", (notFound) => explainMissing(notFound, revision)),
          )
          const read = Effect.fn("Artifacts.read")(function* (path: FilePath, range?: ByteRange) {
            // The revision that was found, because a newer one can be the latest by now.
            const body = yield* storage.get({ id, revision: artifact.revision, path }, range)
            return body === null ? yield* explainMissing(new ArtifactNotFound({ id }), revision) : body
          })
          return { artifact, read }
        })

        /** The conditions for a published artifact, named `a`, to match a filter. */
        const matches = (filter: ArtifactFilter) => [
          sql`a.current_revision IS NOT NULL`,
          // D1 limits LIKE patterns to 50 bytes, so search uses instr.
          ...(filter.search === undefined ? [] : [sql`instr(lower(a.title), lower(${filter.search})) > 0`]),
          ...(filter.repository === undefined ? [] : [sql`a.repository = ${filter.repository}`]),
          ...(filter.missing === undefined ? [] : [sql`a.repository IS NULL`]),
          ...(filter.branch === undefined ? [] : [sql`a.branch = ${filter.branch}`]),
          ...(filter.directory === undefined ? [] : [sql`a.directory = ${filter.directory}`]),
          ...(filter.tag === undefined
            ? []
            : [sql`EXISTS (SELECT 1 FROM artifact_tag f WHERE f.artifact_id = a.id AND f.tag = ${filter.tag})`]),
        ]

        const list = Effect.fn("Artifacts.list")(function* (filter: ArtifactFilter, cursor: string | null) {
          const after = parseCursor(cursor)
          const conditions = [
            ...matches(filter),
            ...(after === undefined ? [] : [sql`(r.created_at, r.artifact_id) < (${after.createdAt}, ${after.id})`]),
          ]
          const rows = yield* sql`
            SELECT a.id, a.title, r.number AS revision, r.file_count, r.total_size, r.created_at,
              a.repository, a.branch, a.directory,
              (SELECT json_group_array(t.tag) FROM artifact_tag t WHERE t.artifact_id = a.id) AS tags
            FROM artifact a JOIN revision r ON r.artifact_id = a.id AND r.number = a.current_revision
            WHERE ${sql.and(conditions)}
            ORDER BY r.created_at DESC, r.artifact_id DESC
            LIMIT ${PAGE_SIZE + 1}`
          const artifacts = (yield* decodeSummaries(rows)).map(toSummary)
          const page = artifacts.slice(0, PAGE_SIZE)
          const last = page.at(-1)
          const hasMore = artifacts.length > PAGE_SIZE && last !== undefined
          return { artifacts: page, nextCursor: hasMore ? `${last.createdAt}.${last.id}` : null }
        })

        const count = Effect.fn("Artifacts.count")(function* (filter: ArtifactFilter) {
          const { repository: _repository, missing: _missing, ...anyRepository } = filter
          const { tag: _tag, ...anyTag } = filter
          const [totals, repositories, tags] = yield* sql.batch([
            sql`SELECT count(*) AS count FROM artifact a WHERE ${sql.and(matches(filter))}`,
            sql`
              SELECT a.repository AS value, count(*) AS count FROM artifact a WHERE ${sql.and(matches(anyRepository))}
              GROUP BY a.repository ORDER BY count(*) DESC, a.repository`,
            sql`
              SELECT t.tag AS value, count(*) AS count FROM artifact_tag t JOIN artifact a ON a.id = t.artifact_id
              WHERE ${sql.and(matches(anyTag))}
              GROUP BY t.tag ORDER BY count(*) DESC, t.tag`,
          ])
          const [total] = yield* decodeTotals(totals)
          const byRepository = yield* decodeCounts(repositories)
          const known = (rows: typeof byRepository) =>
            rows.flatMap((row) => (row.value === null ? [] : [{ value: row.value, count: row.count }]))
          return {
            total: total?.count ?? 0,
            repositories: known(byRepository),
            withoutRepository: byRepository.find((row) => row.value === null)?.count ?? 0,
            tags: known(yield* decodeCounts(tags)),
          }
        })

        const edit = Effect.fn("Artifacts.edit")(function* (ids: ReadonlyArray<ArtifactId>, changes: ArtifactChanges) {
          // One JSON value each, because D1 allows only 100 parameters in a statement.
          const chosen = sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`
          const { repository } = changes
          yield* sql.batch([
            // A branch belongs to its repository, so it means nothing for another one. One that was recorded without a
            // repository stays, because the owner is only filling in what was missing.
            ...(repository === undefined
              ? []
              : [
                  sql`
                    UPDATE artifact SET repository = ${repository}, branch = CASE WHEN repository IS NULL THEN branch END
                    WHERE id IN ${chosen} AND repository IS NOT ${repository}`,
                ]),
            sql`
              DELETE FROM artifact_tag
              WHERE artifact_id IN ${chosen} AND tag IN (SELECT value FROM json_each(${JSON.stringify(changes.removeTags)}))`,
            sql`
              INSERT OR IGNORE INTO artifact_tag (artifact_id, tag)
              SELECT a.id, added.value FROM artifact a, json_each(${JSON.stringify(changes.addTags)}) added
              WHERE a.id IN ${chosen}`,
          ])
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
            .remove(id)
            .pipe(Effect.catch((error) => Effect.logWarning("A later clean-up will remove the files", error)))
        })

        const stored = Effect.gen(function* () {
          const rows = yield* sql`
            SELECT a.id, a.title, a.repository,
              (SELECT json_group_array(t.tag) FROM artifact_tag t WHERE t.artifact_id = a.id) AS tags,
              (SELECT json_group_array(
                  json_object('number', r.number, 'size', r.total_size, 'createdAt', r.created_at) ORDER BY r.number)
                FROM revision r WHERE r.artifact_id = a.id AND r.published_at IS NOT NULL) AS revisions,
              (SELECT count(*) FROM removed_revision d WHERE d.artifact_id = a.id) AS removedRevisions
            FROM artifact a WHERE a.current_revision IS NOT NULL`
          return yield* decodeStored(rows)
        }).pipe(Effect.withSpan("Artifacts.stored"))

        // Works like deleting an artifact: the links stop at once, and the request to remove the files stays for a day.
        const removeRevisions = Effect.fn("Artifacts.removeRevisions")(function* (
          id: ArtifactId,
          revisions: ReadonlyArray<RevisionNumber>,
        ) {
          const now = yield* Clock.currentTimeMillis
          // One JSON value, because D1 allows only 100 parameters in a statement.
          const chosen = sql`r.artifact_id = ${id} AND r.number IN (SELECT value FROM json_each(${JSON.stringify(revisions)}))`
          // A revision with a lower number than the latest one can still be on its way, and then it has to stay too.
          const inUse = sql`
            SELECT r.artifact_id AS id, r.number FROM revision r JOIN artifact a ON a.id = r.artifact_id
            WHERE ${chosen} AND (r.published_at IS NULL OR r.number >= a.current_revision)`
          const removable = sql`FROM revision r WHERE ${chosen} AND NOT EXISTS (${inUse})`
          // The batch is one transaction, so nothing can be published or become the latest between these statements.
          const [found, blocked, , , removed] = yield* sql.batch([
            sql`SELECT id FROM artifact WHERE id = ${id} AND current_revision IS NOT NULL`,
            inUse,
            sql`INSERT INTO removed_revision (artifact_id, number) SELECT r.artifact_id, r.number ${removable}`,
            sql`
              INSERT OR IGNORE INTO revision_file_removal (artifact_id, number, requested_at)
              SELECT r.artifact_id, r.number, ${now} ${removable}`,
            sql`
              DELETE FROM revision
              WHERE artifact_id = ${id} AND number IN (SELECT number FROM removed_revision WHERE artifact_id = ${id})
              RETURNING artifact_id AS id, number`,
          ])
          if (found.length === 0) return yield* new ArtifactNotFound({ id })
          const kept = yield* decodeNumbers(blocked)
          if (kept.length > 0) return yield* new RevisionInUse({ revisions: kept.map(({ number }) => number) })
          yield* Effect.forEach(
            yield* decodeNumbers(removed),
            ({ number }) =>
              storage
                .remove(id, number)
                .pipe(Effect.catch((error) => Effect.logWarning("A later clean-up will remove the files", error))),
            { discard: true },
          )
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
          // The same for later revisions that were never completed, while their artifact stays as it is.
          const abandonedRevisions = sql`
            SELECT artifact_id, number FROM revision
            WHERE number > 1 AND published_at IS NULL AND created_at < ${limit}
            ORDER BY created_at LIMIT ${CLEAN_UP_BATCH}`
          yield* sql.batch([
            sql`
              INSERT OR IGNORE INTO revision_file_removal (artifact_id, number, requested_at)
              SELECT artifact_id, number, ${now} FROM (${abandonedRevisions})`,
            sql`DELETE FROM revision WHERE (artifact_id, number) IN (${abandonedRevisions})`,
          ])
          const due = yield* sql`
            SELECT artifact_id AS id FROM file_removal WHERE requested_at < ${limit}
            ORDER BY requested_at LIMIT ${CLEAN_UP_BATCH}`
          const dueRevisions = yield* sql`
            SELECT artifact_id AS id, number FROM revision_file_removal WHERE requested_at < ${limit}
            ORDER BY requested_at LIMIT ${CLEAN_UP_BATCH}`
          const removals = [
            ...(yield* decodeIds(due)).map(({ id }) =>
              storage.remove(id).pipe(Effect.andThen(sql`DELETE FROM file_removal WHERE artifact_id = ${id}`)),
            ),
            ...(yield* decodeNumbers(dueRevisions)).map(({ id, number }) =>
              storage
                .remove(id, number)
                .pipe(
                  Effect.andThen(
                    sql`DELETE FROM revision_file_removal WHERE artifact_id = ${id} AND number = ${number}`,
                  ),
                ),
            ),
          ]
          yield* Effect.forEach(
            removals,
            // One failure must not keep the others waiting. The request stays, so the next run tries again.
            Effect.catch((error) => Effect.logWarning("Files could not be removed yet", error)),
            { discard: true },
          )
        }).pipe(Effect.withSpan("Artifacts.cleanUp"))

        return Artifacts.of({
          begin,
          beginRevision,
          receive,
          complete,
          get,
          open,
          list,
          count,
          edit,
          remove,
          stored,
          removeRevisions,
          cleanUp,
        })
      }),
    ).pipe(Layer.provide(Storage.layer(options.files)))
}
