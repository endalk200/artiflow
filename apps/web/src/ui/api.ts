import { ArtifactFilter, type ArtifactId, ArtiflowRpcs, RPC_PATH } from "@artiflow/contract"
import { Cause, Effect, Layer, Option, Schema, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Atom, AtomRpc, Reactivity } from "effect/reactivity"
import { RpcClient, RpcSerialization } from "effect/rpc"

export class Api extends AtomRpc.Service<Api>()("@artiflow/web/Api", {
  group: ArtiflowRpcs,
  protocol: RpcClient.layerProtocolHttp({ url: `${location.origin}${RPC_PATH}` }).pipe(
    Layer.provide([FetchHttpClient.layer, RpcSerialization.layerJson]),
  ),
}) {}

const SESSION = ["session"]
const ARTIFACTS = ["artifacts"]
const CLI_TOKENS = ["cli-tokens"]

export const sessionAtom = Api.query("GetSession", undefined, { reactivityKeys: SESSION })

const decodeFilterKey = (key: string) =>
  Schema.decodeEffect(Schema.fromJsonString(ArtifactFilter))(key).pipe(Effect.orDie)

/**
 * A list of pages. Writing to the atom loads the next page. The key is the filter as JSON, so equal filters share.
 *
 * After a change it loads as many pages as were open, so that the owner keeps their place in a long list.
 */
const artifactsByKey = Atom.family((key: string) => {
  let open = 1
  const loadPage = Effect.fnUntraced(function* (cursor: string | null) {
    const api = yield* Api
    return yield* api("ListArtifacts", { filter: yield* decodeFilterKey(key), cursor })
  })
  const pages = Stream.paginate(null as string | null, (cursor) =>
    Effect.gen(function* () {
      const wanted = cursor === null ? open : 1
      const loaded = [yield* loadPage(cursor)]
      let next = loaded[0]?.nextCursor ?? null
      while (next !== null && loaded.length < wanted) {
        const page = yield* loadPage(next)
        loaded.push(page)
        next = page.nextCursor
      }
      open = cursor === null ? loaded.length : open + 1
      return [loaded, Option.fromNullOr(next)] as const
    }),
  )
  return Api.runtime.pull(pages).pipe(Atom.withReactivity(ARTIFACTS))
})
export const artifactsAtom = (filter: ArtifactFilter) => artifactsByKey(JSON.stringify(filter))

export const artifactCountsAtom = (filter: ArtifactFilter) =>
  Api.query("CountArtifacts", { filter }, { reactivityKeys: ARTIFACTS })

export const editArtifactsAtom = Api.mutation("EditArtifacts")
export const editArtifactsKeys = ARTIFACTS

/**
 * Deletes each artifact with a request of its own, because the files of many artifacts are too much work for one. A
 * failure does not stop the others. The result is the ids that could not be deleted, so that they can be tried again.
 */
export const deleteArtifactsAtom = Api.runtime.fn(
  Effect.fnUntraced(function* (ids: ReadonlyArray<ArtifactId>) {
    const api = yield* Api
    const [, failed] = yield* Effect.partition(
      ids,
      (id) =>
        api("DeleteArtifact", { id }).pipe(
          Effect.catchTag("ArtifactNotFound", () => Effect.void),
          // Also when the server broke, which is a defect here.
          Effect.catchCause((cause) => (Cause.hasInterrupts(cause) ? Effect.interrupt : Effect.fail(id))),
        ),
      { concurrency: 5 },
    )
    if (failed.length < ids.length) yield* Reactivity.invalidate(ARTIFACTS)
    return failed
  }),
)

export const cliTokensAtom = Api.query("ListCliTokens", undefined, { reactivityKeys: CLI_TOKENS })
export const cancelCliTokenAtom = Api.mutation("CancelCliToken")
export const cancelCliTokenKeys = CLI_TOKENS

/** A refusal from the sign-in or device login endpoints, in words for the owner. */
export class AuthRefusal extends Schema.TaggedError<AuthRefusal, { readonly brand: unique symbol }>()("AuthRefusal", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
}

const authRuntime = Atom.runtime(FetchHttpClient.layer)

const authRequest = Effect.fnUntraced(function* (
  request: HttpClientRequest.HttpClientRequest,
  refusals: Readonly<Record<number, string>>,
) {
  const http = yield* HttpClient.HttpClient
  const response = yield* http
    .execute(request)
    .pipe(Effect.mapError(() => new AuthRefusal({ reason: "Artiflow could not be reached. Try again." })))
  if (response.status >= 200 && response.status < 300) return response
  const reason =
    response.status === 429
      ? "Too many attempts. Wait a minute, then try again."
      : (refusals[response.status] ?? "Something went wrong. Try again.")
  return yield* new AuthRefusal({ reason })
})

const authPost = (path: string, body: unknown, refusals: Readonly<Record<number, string>> = {}) =>
  authRequest(
    HttpClientRequest.post(`${location.origin}/api/auth${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
    refusals,
  )

export const signInAtom = authRuntime.fn(
  (secret: string) => authPost("/owner/sign-in", { secret }, { 401: "That is not the owner secret." }),
  { reactivityKeys: SESSION },
)

export const signOutAtom = authRuntime.fn<void>()(() => authPost("/sign-out", {}), { reactivityKeys: SESSION })

const EXPIRED = "This code is not valid any more. Run artiflow auth login again."

const DeviceRequest = Schema.Struct({
  user_code: Schema.String,
  status: Schema.Literals(["pending", "approved", "denied"]),
  client_id: Schema.optionalKey(Schema.String),
})

export const deviceRequestAtom = Atom.family((userCode: string) =>
  authRuntime.atom(
    authRequest(
      HttpClientRequest.get(`${location.origin}/api/auth/device`).pipe(
        HttpClientRequest.setUrlParam("user_code", userCode),
      ),
      { 400: EXPIRED },
    ).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(DeviceRequest)),
      Effect.catchTag(["SchemaError", "HttpClientError"], () => new AuthRefusal({ reason: EXPIRED })),
    ),
  ),
)

export const answerDeviceAtom = authRuntime.fn(
  ({ userCode, approve }: { readonly userCode: string; readonly approve: boolean }) =>
    authPost(approve ? "/device/approve" : "/device/deny", { userCode }, { 400: EXPIRED, 403: EXPIRED }).pipe(
      Effect.as(approve ? ("approved" as const) : ("denied" as const)),
    ),
  { reactivityKeys: CLI_TOKENS },
)
