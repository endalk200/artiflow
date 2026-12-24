import { env } from "cloudflare:workers"
import { D1Client } from "@effect/sql-d1"
import { Effect, Layer, Scheduler } from "effect"
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Access } from "./Access.ts"
import { Artifacts } from "./Artifacts.ts"
import { requireCompatibility } from "./compatibility.ts"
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

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

export default {
  fetch: (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    // Cloudflare also answers http://, where the owner secret and the links would travel unprotected.
    if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname)) {
      url.protocol = "https:"
      return Promise.resolve(Response.redirect(url.href, 308))
    }
    if (url.pathname.startsWith("/api/")) return requireCompatibility(request, (accepted) => app.handler(accepted))
    if (url.pathname.startsWith("/c/")) return app.handler(request)
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- DOM and Workers name the same types differently
    return env.ASSETS.fetch(request as never) as unknown as Promise<Response>
  },
  scheduled: () =>
    Effect.runPromise(
      Effect.all([Artifacts.use((artifacts) => artifacts.cleanUp), Access.use((access) => access.cleanUp)], {
        discard: true,
      }).pipe(Effect.provide(ServicesLayer.pipe(Layer.provideMerge(SyncScheduler)))),
    ),
}
