import { ArtifactId, FilePath, RevisionNumber } from "@artiflow/contract"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Access } from "./Access.ts"
import { Artifacts } from "./Artifacts.ts"
import { hideInternals } from "./internalErrors.ts"

const PREFIX = "/api/uploads/"

const UploadAddress = Schema.Struct({ id: ArtifactId, revision: RevisionNumber, path: FilePath })

const parseAddress = Effect.fnUntraced(function* (url: string) {
  const [id, revision, ...path] = new URL(url).pathname.slice(PREFIX.length).split("/")
  const decodedPath = yield* Effect.try({
    try: () => path.map(decodeURIComponent).join("/"),
    catch: () => "malformed" as const,
  })
  return yield* Schema.decodeUnknownEffect(UploadAddress)({ id, revision: Number(revision), path: decodedPath })
})

/** Receives one declared file. The body streams straight into R2 and is never held in memory. */
export const UploadRoute = HttpRouter.add(
  "PUT",
  `${PREFIX}*`,
  Effect.gen(function* () {
    const access = yield* Access
    const artifacts = yield* Artifacts
    const request = yield* HttpServerRequest.HttpServerRequest

    if ((yield* hideInternals(access.identify(request.headers))) === "anyone") {
      return HttpServerResponse.text("Sign in is required", { status: 401 })
    }
    const web = yield* HttpServerRequest.toWeb(request)
    const address = yield* parseAddress(web.url).pipe(Effect.option)
    if (address._tag === "None") return HttpServerResponse.text("Invalid upload address", { status: 400 })

    const file = { size: Number(request.headers["content-length"]), body: web.body }
    return yield* hideInternals(artifacts.receive(address.value, file)).pipe(
      Effect.as(HttpServerResponse.empty({ status: 204 })),
      Effect.catchTags({
        ArtifactNotFound: () => Effect.succeed(HttpServerResponse.text("This file is not expected", { status: 404 })),
        WrongFileSize: ({ message }) => Effect.succeed(HttpServerResponse.text(message, { status: 400 })),
      }),
    )
  }),
)
