import { ArtifactId, FilePath, RevisionNumber } from "@artiflow/contract"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Access } from "./Access.ts"
import { Artifacts } from "./Artifacts.ts"
import { hideInternals } from "./internalErrors.ts"
import { Storage } from "./Storage.ts"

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
    const storage = yield* Storage
    const request = yield* HttpServerRequest.HttpServerRequest

    if ((yield* hideInternals(access.identify(request.headers))) === "anyone") {
      return HttpServerResponse.text("Sign in is required", { status: 401 })
    }
    const web = yield* HttpServerRequest.toWeb(request)
    const address = yield* parseAddress(web.url).pipe(Effect.option)
    if (address._tag === "None") return HttpServerResponse.text("Invalid upload address", { status: 400 })

    const file = yield* hideInternals(
      artifacts.expectedFile(address.value.id, address.value.revision, address.value.path),
    ).pipe(Effect.option)
    if (file._tag === "None") return HttpServerResponse.text("This file is not expected", { status: 404 })
    if (Number(request.headers["content-length"]) !== file.value.size) {
      return HttpServerResponse.text(`Expected exactly ${file.value.size} bytes`, { status: 400 })
    }
    yield* hideInternals(storage.put(address.value, file.value, web.body))
    return HttpServerResponse.empty({ status: 204 })
  }),
)
