import { Schema } from "effect"
import { Rpc, RpcGroup, RpcMiddleware } from "effect/rpc"
import {
  ArtifactNotFound,
  CliTokenNotFound,
  PublishRejected,
  RevisionInUse,
  Unauthorized,
  UploadIncomplete,
} from "./errors.ts"
import {
  Artifact,
  ArtifactChanges,
  ArtifactCounts,
  ArtifactFile,
  ArtifactFilter,
  ArtifactId,
  ArtifactPage,
  CliToken,
  FilePath,
  RevisionNumber,
  Source,
  StoredArtifact,
  Tag,
  Title,
} from "./models.ts"

/** Rejects a call unless it comes from the owner's browser session or a CLI token. */
export class OwnerOnly extends RpcMiddleware.Service<OwnerOnly>()("@artiflow/contract/OwnerOnly", {
  error: Unauthorized,
}) {}

/** Rejects a call unless it comes from the owner's browser session, so that a CLI token cannot manage CLI tokens. */
export class OwnerBrowserOnly extends RpcMiddleware.Service<OwnerBrowserOnly>()("@artiflow/contract/OwnerBrowserOnly", {
  error: Unauthorized,
}) {}

const PublicRpcs = RpcGroup.make(
  Rpc.make("GetArtifact", { payload: { id: ArtifactId }, success: Artifact, error: ArtifactNotFound }),
  Rpc.make("GetSession", { success: Schema.Struct({ signedIn: Schema.Boolean }) }),
)

const OwnerRpcs = RpcGroup.make(
  Rpc.make("BeginPublish", {
    payload: {
      title: Title,
      entry: Schema.NullOr(FilePath),
      files: Schema.Array(ArtifactFile),
      source: Source,
      tags: Schema.Array(Tag),
    },
    success: Schema.Struct({ id: ArtifactId, revision: RevisionNumber }),
    error: PublishRejected,
  }),
  /**
   * Adds a revision to a published artifact. This is a call of its own, and not an option of BeginPublish, because a
   * server ignores an option it does not know and would create a new artifact.
   */
  Rpc.make("BeginRevision", {
    payload: {
      id: ArtifactId,
      entry: Schema.NullOr(FilePath),
      files: Schema.Array(ArtifactFile),
      /** Replaces the title. */
      title: Schema.optionalKey(Title),
      /** Added to the tags that the artifact has. */
      tags: Schema.Array(Tag),
    },
    success: Schema.Struct({ id: ArtifactId, revision: RevisionNumber }),
    error: Schema.Union([ArtifactNotFound, PublishRejected]),
  }),
  /** Publishes a new artifact or a revision whose files have all arrived. Until then, nothing changes for anyone. */
  Rpc.make("CompletePublish", {
    payload: { id: ArtifactId, revision: RevisionNumber },
    success: Artifact,
    error: Schema.Union([ArtifactNotFound, UploadIncomplete]),
  }),
  Rpc.make("ListArtifacts", {
    payload: { filter: ArtifactFilter, cursor: Schema.NullOr(Schema.String) },
    success: ArtifactPage,
  }),
  Rpc.make("DeleteArtifact", { payload: { id: ArtifactId }, error: ArtifactNotFound }),
  /** Lets a CLI cancel its own token when it signs out. A browser session is not affected. */
  Rpc.make("CancelOwnCliToken"),
).middleware(OwnerOnly)

const OwnerBrowserRpcs = RpcGroup.make(
  Rpc.make("CountArtifacts", { payload: { filter: ArtifactFilter }, success: ArtifactCounts }),
  /** Changes all of them or none. Artifacts that no longer exist are left out. */
  Rpc.make("EditArtifacts", { payload: { ids: Schema.Array(ArtifactId), changes: ArtifactChanges } }),
  /** Every published artifact, in no particular order. Uploads that are not finished are left out. */
  Rpc.make("GetStorage", { success: Schema.Array(StoredArtifact) }),
  /** Removes earlier revisions for good: all of them or none. Those that were removed before are left out. */
  Rpc.make("RemoveRevisions", {
    payload: { id: ArtifactId, revisions: Schema.Array(RevisionNumber) },
    error: Schema.Union([ArtifactNotFound, RevisionInUse]),
  }),
  Rpc.make("ListCliTokens", { success: Schema.Array(CliToken) }),
  Rpc.make("CancelCliToken", { payload: { id: Schema.String }, error: CliTokenNotFound }),
).middleware(OwnerBrowserOnly)

export class ArtiflowRpcs extends PublicRpcs.merge(OwnerRpcs, OwnerBrowserRpcs) {}
