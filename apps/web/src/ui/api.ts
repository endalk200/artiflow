import { ArtifactFilter, ArtiflowRpcs, RPC_PATH } from "@artiflow/contract"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Atom, AtomRpc } from "effect/reactivity"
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

/** A list of pages. Writing to the atom loads the next page. The key is the filter as JSON, so equal filters share. */
const artifactsByKey = Atom.family((key: string) =>
  Api.runtime
    .pull(
      Stream.paginate(null as string | null, (cursor) =>
        Effect.gen(function* () {
          const api = yield* Api
          const filter = yield* decodeFilterKey(key)
          const page = yield* api("ListArtifacts", { filter, cursor })
          return [[page], Option.fromNullOr(page.nextCursor)] as const
        }),
      ),
    )
    .pipe(Atom.withReactivity(ARTIFACTS)),
)
export const artifactsAtom = (filter: ArtifactFilter) => artifactsByKey(JSON.stringify(filter))

export const deleteArtifactAtom = Api.mutation("DeleteArtifact")
export const deleteArtifactKeys = ARTIFACTS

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
