import { Schema } from "effect"
import { ArtifactId, FilePath, RevisionNumber } from "./models.ts"

export class Unauthorized extends Schema.TaggedError<Unauthorized, { readonly brand: unique symbol }>()(
  "Unauthorized",
  {},
) {
  override get message() {
    return "Sign in is required"
  }
}

export class ArtifactNotFound extends Schema.TaggedError<ArtifactNotFound, { readonly brand: unique symbol }>()(
  "ArtifactNotFound",
  { id: ArtifactId },
) {
  override get message() {
    return `Artifact ${this.id} was not found`
  }
}

/** The files or their description break a rule, so publishing never started. */
export class PublishRejected extends Schema.TaggedError<PublishRejected, { readonly brand: unique symbol }>()(
  "PublishRejected",
  { reason: Schema.String },
) {
  override get message() {
    return this.reason
  }
}

/** Publishing was completed before every declared file had arrived. */
export class UploadIncomplete extends Schema.TaggedError<UploadIncomplete, { readonly brand: unique symbol }>()(
  "UploadIncomplete",
  { missing: Schema.Array(FilePath) },
) {
  override get message() {
    return `${this.missing.length} file(s) have not been uploaded`
  }
}

/** The artifact link shows the latest revision, and an unfinished one is still being published, so both have to stay. */
export class RevisionInUse extends Schema.TaggedError<RevisionInUse, { readonly brand: unique symbol }>()(
  "RevisionInUse",
  { revisions: Schema.Array(RevisionNumber) },
) {
  override get message() {
    return `Only an earlier revision can be removed, and these are not: ${this.revisions.join(", ")}`
  }
}

export class CliTokenNotFound extends Schema.TaggedError<CliTokenNotFound, { readonly brand: unique symbol }>()(
  "CliTokenNotFound",
  { id: Schema.String },
) {
  override get message() {
    return "That CLI token no longer exists"
  }
}
