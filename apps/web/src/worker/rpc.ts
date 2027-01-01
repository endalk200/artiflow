import { ArtiflowRpcs, OwnerBrowserOnly, OwnerOnly, RPC_PATH, Unauthorized } from "@artiflow/contract"
import { ByteSize, Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { Access } from "./Access.ts"
import { Artifacts } from "./Artifacts.ts"
import { hideInternals } from "./internalErrors.ts"

const HandlersLayer = ArtiflowRpcs.toLayer(
  Effect.gen(function* () {
    const access = yield* Access
    const artifacts = yield* Artifacts
    return ArtiflowRpcs.of({
      GetArtifact: ({ id }) => hideInternals(artifacts.get(id)),
      GetSession: (_, { headers }) =>
        hideInternals(access.identify(headers)).pipe(Effect.map((caller) => ({ signedIn: caller !== "anyone" }))),
      BeginPublish: (artifact) => hideInternals(artifacts.begin(artifact)),
      BeginRevision: ({ id, ...revision }) => hideInternals(artifacts.beginRevision(id, revision)),
      CompletePublish: ({ id, revision }) => hideInternals(artifacts.complete(id, revision)),
      ListArtifacts: ({ filter, cursor }) => hideInternals(artifacts.list(filter, cursor)),
      DeleteArtifact: ({ id }) => hideInternals(artifacts.remove(id)),
      CancelOwnCliToken: (_, { headers }) => hideInternals(access.cancelOwnCliToken(headers)),
      CountArtifacts: ({ filter }) => hideInternals(artifacts.count(filter)),
      EditArtifacts: ({ ids, changes }) => hideInternals(artifacts.edit(ids, changes)),
      GetStorage: () => hideInternals(artifacts.stored),
      RemoveRevisions: ({ id, revisions }) => hideInternals(artifacts.removeRevisions(id, revisions)),
      ListCliTokens: () => hideInternals(access.listCliTokens),
      CancelCliToken: ({ id }) => hideInternals(access.cancelCliToken(id)),
    })
  }),
)

const OwnerOnlyLayer = Layer.effect(
  OwnerOnly,
  Effect.gen(function* () {
    const access = yield* Access
    return OwnerOnly.of((effect, { headers }) =>
      Effect.flatMap(hideInternals(access.identify(headers)), (caller) =>
        caller === "anyone" ? new Unauthorized() : effect,
      ),
    )
  }),
)

const OwnerBrowserOnlyLayer = Layer.effect(
  OwnerBrowserOnly,
  Effect.gen(function* () {
    const access = yield* Access
    return OwnerBrowserOnly.of((effect, { headers }) =>
      Effect.flatMap(hideInternals(access.identify(headers)), (caller) =>
        caller === "browser" ? effect : new Unauthorized(),
      ),
    )
  }),
)

// Anyone can call this address, and a call is read into memory. The largest honest one is a list of a few thousand files.
const LimitBody = HttpRouter.middleware((effect) =>
  Effect.provideService(effect, HttpServerRequest.MaxBodySize, ByteSize.fromInputUnsafe("8 MB")),
).layer

export const RpcRoute = RpcServer.layerHttp({
  group: ArtiflowRpcs,
  path: RPC_PATH,
  protocol: "http",
  // Otherwise one call that breaks also ends every other call that its caller is waiting for.
  disableFatalDefects: true,
}).pipe(Layer.provide([HandlersLayer, OwnerOnlyLayer, OwnerBrowserOnlyLayer, RpcSerialization.layerJson, LimitBody]))
