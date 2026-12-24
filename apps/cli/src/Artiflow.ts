import {
  type Artifact,
  type ArtifactFile,
  type ArtifactId,
  ArtiflowRpcs,
  type FilePath,
  RPC_PATH,
  type RevisionNumber,
  type Source,
  uploadPath,
} from "@artiflow/contract"
import { Effect, Layer, type Redacted } from "effect"
import { HttpBody, HttpClient, HttpClientRequest } from "effect/http"
import { RpcClient } from "effect/rpc"
import { CliFailure } from "./CliFailure.ts"
import { Compatibility } from "./Compatibility.ts"
import { Connections } from "./Connection.ts"

const UPLOADS_AT_ONCE = 4

/** The connection stays open for as long as the scope of the command that uses it. */
export const connectTo = Effect.fnUntraced(function* (server: string, token: Redacted.Redacted) {
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolHttp({
      url: `${server}${RPC_PATH}`,
      transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(token)),
    }),
  )
  return yield* RpcClient.make(ArtiflowRpcs).pipe(Effect.provide(protocol))
})

/** The client for the Artiflow this CLI is connected to. */
export const connect = Effect.gen(function* () {
  const { server, token } = yield* (yield* Connections).current
  return { server, token, client: yield* connectTo(server, token) }
})

/** Explains the failures that every call can have. */
export const explainFailures =
  (server: string) =>
  <A, E extends { readonly _tag: string; readonly message: string }, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.catch((error) => {
        switch (error._tag) {
          case "Unauthorized":
            return new CliFailure({
              reason: `${server} did not accept this CLI's token. It may have been cancelled. Run: artiflow auth login ${server}`,
            })
          case "RpcClientError":
            return Compatibility.use(({ fail }) => fail(server, `Could not reach an Artiflow at ${server}`))
          default:
            return new CliFailure({ reason: error.message })
        }
      }),
      // A defect is a problem inside the server. Its log has the details.
      Effect.catchDefect(() =>
        Compatibility.use(({ fail }) => fail(server, `Something went wrong in the Artiflow at ${server}`)),
      ),
    )

export interface LocalFile extends ArtifactFile {
  readonly location: string
}

interface Content {
  readonly entry: FilePath | null
  readonly files: ReadonlyArray<LocalFile>
  readonly tags: ReadonlyArray<string>
}

export interface NewArtifact extends Content {
  readonly title: string
  readonly source: Source
}

export interface NewRevision extends Content {
  readonly id: ArtifactId
  /** Replaces the title. Without it, the artifact keeps the title it has. */
  readonly title?: string
}

const uploadFile = Effect.fnUntraced(function* (
  server: string,
  token: Redacted.Redacted,
  target: { readonly id: ArtifactId; readonly revision: RevisionNumber },
  file: LocalFile,
) {
  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.filterStatusOk,
    // Sending the same file twice stores the same content, so a failed upload is safe to repeat.
    HttpClient.retryTransient({ times: 3 }),
  )
  const reason = `Could not upload ${file.path}. Run the command again to retry.`
  const body = yield* HttpBody.file(file.location, { contentType: file.contentType }).pipe(
    Effect.mapError(() => new CliFailure({ reason })),
  )
  yield* HttpClientRequest.put(`${server}${uploadPath(target.id, target.revision, file.path)}`).pipe(
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.setBody(body),
    http.execute,
    Effect.scoped,
    Effect.catch(() => Compatibility.use(({ fail }) => fail(server, reason))),
  )
})

/** Publishes a new artifact, or a revision when the input names an artifact. */
export const publish = Effect.fn("publish")(function* (input: NewArtifact | NewRevision) {
  const { server, token, client } = yield* connect
  const files = input.files.map(({ path, size, contentType }) => ({ path, size, contentType }))
  const target = yield* (
    "id" in input ? client.BeginRevision({ ...input, files }) : client.BeginPublish({ ...input, files })
  ).pipe(explainFailures(server))
  yield* Effect.forEach(input.files, (file) => uploadFile(server, token, target, file), {
    concurrency: UPLOADS_AT_ONCE,
    discard: true,
  })
  const artifact: Artifact = yield* client.CompletePublish(target).pipe(explainFailures(server))
  return { server, artifact }
})
