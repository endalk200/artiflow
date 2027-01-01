import { Schema } from "effect"

/** The opaque, unguessable identity of an artifact. It is also its link, so it must never be derived or sequential. */
export const ArtifactId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9A-Za-z]{24}$/u, { message: "Expected an artifact id" })),
  Schema.brand("ArtifactId"),
)
export type ArtifactId = typeof ArtifactId.Type

export const RevisionNumber = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(1)),
  Schema.brand("RevisionNumber"),
)
export type RevisionNumber = typeof RevisionNumber.Type

// R2 allows 1024 bytes for the full name of a stored file, which also holds the artifact id and the revision.
const MAX_PATH_BYTES = 900

const isSafeFilePath = (path: string): boolean =>
  path.length > 0 &&
  new TextEncoder().encode(path).length <= MAX_PATH_BYTES &&
  // oxlint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
  !/[\u0000-\u001f\u007f\\]/.test(path) &&
  path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")

/** A relative path with forward slashes that cannot leave the artifact it belongs to. */
export const FilePath = Schema.String.pipe(
  Schema.check(Schema.makeFilter(isSafeFilePath, { message: "Expected a relative file path without '.' or '..'" })),
  Schema.brand("FilePath"),
)
export type FilePath = typeof FilePath.Type

export const Title = Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(200)))

export const Tag = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,49}$/u, {
      message: "A tag uses lowercase letters, digits, '.', '_' or '-', and has at most 50 characters",
    }),
  ),
)

export const ArtifactFile = Schema.Struct({
  path: FilePath,
  size: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))),
  contentType: Schema.String.pipe(Schema.check(Schema.isPattern(/^[\w.+-]+\/[\w.+-]+(; charset=utf-8)?$/u))),
})
export type ArtifactFile = typeof ArtifactFile.Type

export const SourceText = Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(300)))

/** Where an artifact came from. Every part is optional, and only the owner can see it. */
export const Source = Schema.Struct({
  repository: Schema.optionalKey(SourceText),
  branch: Schema.optionalKey(SourceText),
  directory: Schema.optionalKey(SourceText),
})
export type Source = typeof Source.Type

/** What anyone with the artifact link can see. It must not contain the source or tags. */
export const Artifact = Schema.Struct({
  id: ArtifactId,
  title: Title,
  revision: RevisionNumber,
  entry: Schema.NullOr(FilePath),
  files: Schema.Array(ArtifactFile),
  createdAt: Schema.Finite,
})
export type Artifact = typeof Artifact.Type

/** What the owner sees when managing artifacts. */
export const ArtifactSummary = Schema.Struct({
  id: ArtifactId,
  title: Title,
  revision: RevisionNumber,
  fileCount: Schema.Int,
  totalSize: Schema.Int,
  /** The date of the latest revision, which the size and the number of files also describe. */
  createdAt: Schema.Finite,
  source: Source,
  tags: Schema.Array(Tag),
})
export type ArtifactSummary = typeof ArtifactSummary.Type

export const SearchText = Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(100)))

export const ArtifactFilter = Schema.Struct({
  search: Schema.optionalKey(SearchText),
  tag: Schema.optionalKey(Tag),
  repository: Schema.optionalKey(SourceText),
  branch: Schema.optionalKey(SourceText),
  directory: Schema.optionalKey(SourceText),
  /** Only artifacts that this was never recorded for. */
  missing: Schema.optionalKey(Schema.Literal("repository")),
})
export type ArtifactFilter = typeof ArtifactFilter.Type

export const ArtifactPage = Schema.Struct({
  artifacts: Schema.Array(ArtifactSummary),
  nextCursor: Schema.NullOr(Schema.String),
})

const ValueCount = Schema.Struct({ value: Schema.String, count: Schema.Int })
export type ValueCount = typeof ValueCount.Type

/** How many artifacts a filter matches, and how many each other choice of repository or tag would match. */
export const ArtifactCounts = Schema.Struct({
  total: Schema.Int,
  /** Counted without the filter's own repository, so that the other repositories stay available. */
  repositories: Schema.Array(ValueCount),
  withoutRepository: Schema.Int,
  /** Counted without the filter's own tag. */
  tags: Schema.Array(ValueCount),
})
export type ArtifactCounts = typeof ArtifactCounts.Type

/** What to change about the details that only the owner sees. */
export const ArtifactChanges = Schema.Struct({
  /** Replaces the repository. NULL removes it, and leaving it out keeps it. */
  repository: Schema.optionalKey(Schema.NullOr(SourceText)),
  addTags: Schema.Array(Tag),
  removeTags: Schema.Array(Tag),
})
export type ArtifactChanges = typeof ArtifactChanges.Type

/** An artifact with the space that each of its published revisions uses. */
export const StoredArtifact = Schema.Struct({
  id: ArtifactId,
  title: Title,
  repository: Schema.NullOr(Schema.String),
  tags: Schema.Array(Tag),
  /** Oldest first, so the last one is the latest. */
  revisions: Schema.NonEmptyArray(
    Schema.Struct({ number: RevisionNumber, size: Schema.Int, createdAt: Schema.Finite }),
  ),
  /** How many revisions the owner removed. */
  removedRevisions: Schema.Int,
})
export type StoredArtifact = typeof StoredArtifact.Type

export const CliToken = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  createdAt: Schema.Finite,
  expiresAt: Schema.Finite,
})
export type CliToken = typeof CliToken.Type
