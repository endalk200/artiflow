import { Schema } from "effect"
import { Rpc, RpcGroup, RpcMiddleware } from "effect/rpc"
import { ArtifactNotFound, CliTokenNotFound, PublishRejected, Unauthorized, UploadIncomplete } from "./errors.ts"
import {
  Artifact,
  ArtifactFile,
  ArtifactFilter,
  ArtifactId,
  ArtifactPage,
  CliToken,
  FilePath,
  RevisionNumber,
  Source,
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
  Rpc.make("ListCliTokens", { success: Schema.Array(CliToken) }),
  Rpc.make("CancelCliToken", { payload: { id: Schema.String }, error: CliTokenNotFound }),
).middleware(OwnerBrowserOnly)

export class ArtiflowRpcs extends PublicRpcs.merge(OwnerRpcs, OwnerBrowserRpcs) {}
