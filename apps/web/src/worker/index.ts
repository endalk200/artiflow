import { env } from "cloudflare:workers"
import { D1Client } from "@effect/sql-d1"
import { Effect, Layer, Scheduler } from "effect"
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Access } from "./Access.ts"
import { Artifacts } from "./Artifacts.ts"
import { ContentRoute } from "./content.ts"
import { hideInternals } from "./internalErrors.ts"
import { RpcRoute } from "./rpc.ts"
import { Storage } from "./Storage.ts"
import { UploadRoute } from "./uploads.ts"

const configuredMaxFiles = Number(env.MAX_FILES_PER_ARTIFACT)
const maxFiles = Number.isInteger(configuredMaxFiles) && configuredMaxFiles > 0 ? configuredMaxFiles : 500

const ServicesLayer = Layer.mergeAll(
  Artifacts.layer({ maxFiles }),
  Access.layer({ database: env.DB, ownerSecret: env.ARTIFLOW_OWNER_SECRET ?? "" }),
).pipe(Layer.provideMerge(Layer.mergeAll(Storage.layer(env.FILES), D1Client.layer({ db: env.DB }))))

const AuthRoute = HttpRouter.add(
  "*",
  "/api/auth/*",
  Effect.gen(function* () {
    const access = yield* Access
    const request = yield* HttpServerRequest.toWeb(yield* HttpServerRequest.HttpServerRequest)
    return HttpServerResponse.fromWeb(yield* hideInternals(access.handleAuthRequest(request)))
  }),
)

// Fibers that are scheduled through a shared timer would run in the context of another request.
const SyncScheduler = Layer.succeed(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync"))

const app = HttpRouter.toWebHandler(
  Layer.mergeAll(RpcRoute, UploadRoute, ContentRoute, AuthRoute).pipe(
    // Merged rather than only provided, because routes read these services for each request.
    Layer.provideMerge(ServicesLayer),
    Layer.provideMerge(HttpServer.layerServices),
    Layer.provideMerge(SyncScheduler),
  ),
)

export default {
  fetch: (request: Request) => app.handler(request),
  scheduled: () =>
    Effect.runPromise(
      Effect.all([Artifacts.use((artifacts) => artifacts.cleanUp), Access.use((access) => access.cleanUp)], {
        discard: true,
      }).pipe(Effect.provide(ServicesLayer.pipe(Layer.provideMerge(SyncScheduler)))),
    ),
}
