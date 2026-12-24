import { ArtifactId, FilePath, RevisionNumber } from "@artiflow/contract"
import type { R2Range } from "@cloudflare/workers-types"
import { Effect, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Artifacts } from "./Artifacts.ts"
import { hideInternals } from "./internalErrors.ts"
import { Storage } from "./Storage.ts"

const PREFIX = "/c/"

// Without allow-same-origin the page gets an opaque origin, which keeps it away from the owner's session.
const SANDBOX = [
  "sandbox",
  "allow-downloads",
  "allow-forms",
  "allow-modals",
  "allow-pointer-lock",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-presentation",
  "allow-scripts",
].join(" ")

const contentHeaders = (contentType: string): Record<string, string> => ({
  "content-type": contentType,
  // A PDF cannot script this origin, and browsers refuse to show one inside a sandbox.
  ...(contentType === "application/pdf" ? {} : { "content-security-policy": SANDBOX }),
  // An artifact's own scripts, fonts and data are cross-origin to its opaque origin.
  "access-control-allow-origin": "*",
  "cross-origin-resource-policy": "cross-origin",
  "x-content-type-options": "nosniff",
  // The link is what grants access, so it must not leak to the sites an artifact loads from, or to search engines.
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex",
  // Caches must ask again every time, because deleting an artifact has to take effect at once.
  "cache-control": "no-cache",
  "accept-ranges": "bytes",
})

const Target = Schema.Struct({ id: ArtifactId, revision: Schema.optionalKey(RevisionNumber) })

/** Splits "/c/<id>/<path>" and "/c/<id>@<revision>/<path>". */
const parseTarget = (pathname: string) =>
  Option.gen(function* () {
    const [reference = "", ...segments] = pathname.slice(PREFIX.length).split("/")
    const [id, revision] = reference.split("@")
    const target = yield* Schema.decodeUnknownOption(Target)(
      revision === undefined ? { id } : { id, revision: Number(revision) },
    )
    const path = yield* Option.liftThrowable(() => segments.map(decodeURIComponent).join("/"))()
    return { ...target, path, hasSlash: segments.length > 0 }
  })

type RangeRequest =
  | { readonly _tag: "Whole" }
  | { readonly _tag: "Part"; readonly start: number; readonly end: number }
  | { readonly _tag: "Unsatisfiable" }

/** Reads a single byte range. Anything else gets the whole file, which the HTTP specification allows. */
export const parseRange = (header: string | undefined, size: number): RangeRequest => {
  const match = header === undefined ? null : /^bytes=(\d*)-(\d*)$/.exec(header)
  if (match === null || (match[1] === "" && match[2] === "")) return { _tag: "Whole" }
  const suffix = match[1] === ""
  const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1])
  const end = suffix || match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1)
  if (!suffix && match[2] !== "" && Number(match[2]) < start) return { _tag: "Whole" }
  if (start >= size || (suffix && Number(match[2]) === 0)) return { _tag: "Unsatisfiable" }
  return { _tag: "Part", start, end }
}

/** Whether the browser already has this content. The comparison is weak, as HTTP requires for If-None-Match. */
const isUnchanged = (header: string | undefined, etag: string) =>
  header !== undefined &&
  header.split(",").some((candidate) => {
    const value = candidate.trim()
    return value === "*" || value.replace(/^W\//, "") === etag
  })

const notFound = HttpServerResponse.text("Not found", {
  status: 404,
  headers: { "cache-control": "no-store", "content-security-policy": SANDBOX },
})

const serve = Effect.gen(function* () {
  const artifacts = yield* Artifacts
  const storage = yield* Storage
  const request = yield* HttpServerRequest.HttpServerRequest
  const web = yield* HttpServerRequest.toWeb(request)

  const url = new URL(web.url)
  const target = Option.getOrUndefined(parseTarget(url.pathname))
  if (target === undefined) return notFound
  const artifact = yield* hideInternals(artifacts.get(target.id, target.revision)).pipe(
    Effect.catchTag("ArtifactNotFound", () => Effect.undefined),
  )
  if (artifact === undefined) return notFound

  const base = `${PREFIX}${artifact.id}${target.revision === undefined ? "" : `@${target.revision}`}/`
  if (target.path === "") {
    if (artifact.entry === null) return notFound
    // Relative addresses inside the entry only work when the browser is at the entry's own folder.
    if (!target.hasSlash || artifact.entry.includes("/")) {
      const location = `${base}${artifact.entry.split("/").map(encodeURIComponent).join("/")}${url.search}`
      return HttpServerResponse.redirect(location, {
        status: 302,
        headers: { "cache-control": "no-cache", "access-control-allow-origin": "*", "referrer-policy": "no-referrer" },
      })
    }
  }
  const wanted =
    target.path === "" ? artifact.entry : target.path.endsWith("/") ? `${target.path}index.html` : target.path
  const file = artifact.files.find((candidate) => candidate.path === wanted)
  if (file === undefined) return notFound

  const headers = contentHeaders(file.contentType)
  // Revisions never change, so the address of a file inside one identifies its content.
  const etag = `"${artifact.revision}-${encodeURIComponent(file.path)}"`
  headers["etag"] = etag
  if (isUnchanged(request.headers["if-none-match"], etag)) return HttpServerResponse.empty({ status: 304, headers })

  const ifRange = request.headers["if-range"]
  const range =
    // Ranges are defined only for GET.
    request.method === "GET" && (ifRange === undefined || ifRange === etag)
      ? parseRange(request.headers["range"], file.size)
      : ({ _tag: "Whole" } as const)
  if (range._tag === "Unsatisfiable") {
    return HttpServerResponse.empty({ status: 416, headers: { ...headers, "content-range": `bytes */${file.size}` } })
  }
  const length = range._tag === "Part" ? range.end - range.start + 1 : file.size
  const status = range._tag === "Part" ? 206 : 200
  headers["content-length"] = String(length)
  if (range._tag === "Part") headers["content-range"] = `bytes ${range.start}-${range.end}/${file.size}`
  if (request.method === "HEAD") return HttpServerResponse.fromWeb(new Response(null, { status, headers }))

  const r2Range: R2Range | undefined = range._tag === "Part" ? { offset: range.start, length } : undefined
  const address = { id: artifact.id, revision: artifact.revision, path: FilePath.make(file.path) }
  const object = yield* hideInternals(storage.get(address, r2Range))
  if (object === null) return notFound
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- DOM and Workers name the same stream differently
  const body = object.body as unknown as ReadableStream
  return HttpServerResponse.fromWeb(new Response(body, { status, headers }), { raw: true })
})

/** Serves an artifact on its own, without an Artiflow page around it. */
export const ContentRoute = HttpRouter.add("GET", `${PREFIX}*`, serve)
