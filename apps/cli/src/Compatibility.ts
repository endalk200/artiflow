import { COMPATIBILITY_HEADER, COMPATIBILITY_NUMBER } from "@artiflow/contract"
import { Context, Effect, Layer, Ref } from "effect"
import { HttpClient, HttpClientError, HttpClientRequest, type HttpClientResponse } from "effect/http"
import { CliFailure } from "./CliFailure.ts"

const UPDATE_CLI = "Update the CLI: npm install --global artiflow@latest"
const UPDATE_SERVER = "Update the server: https://github.com/endalk200/artiflow#install-artiflow"

/** What the server's answers have shown so far. "silent" means that it answered without stating a number. */
type Evidence = "none" | "silent" | "fits" | "newer" | "older"

/** Evidence only gets stronger, so requests that run at the same time cannot hide what one of them has shown. */
const consider = (evidence: Evidence, answer: HttpClientResponse.HttpClientResponse): Evidence => {
  if (evidence === "newer" || evidence === "older") return evidence
  const stated = answer.headers[COMPATIBILITY_HEADER]
  if (stated !== undefined) {
    const number = Number(stated)
    return number === COMPATIBILITY_NUMBER ? "fits" : number > COMPATIBILITY_NUMBER ? "newer" : "older"
  }
  // A proxy in front of the server states no number either. Its refusals say nothing about the server's version.
  return evidence === "fits" || answer.status === 429 || answer.status >= 500 ? evidence : "silent"
}

const explain = (evidence: Evidence, server: string, reason: string): string => {
  switch (evidence) {
    case "newer":
      return `${server} is newer than this CLI. ${UPDATE_CLI}`
    case "older":
      return `${server} is older than this CLI. ${UPDATE_SERVER}`
    case "silent":
      return `${reason.replace(/\.$/, "")}. It may be older than this CLI, or not an Artiflow. Check the address. ${UPDATE_SERVER}`
    case "none":
    case "fits":
      return reason
  }
}

/** Finds out whether this CLI and the server it talks to fit together. A command talks to one server. */
export class Compatibility extends Context.Service<
  Compatibility,
  {
    /**
     * Fails with the given reason, or with the mismatch when the two do not fit together. Errors that the server itself
     * put into words, such as a cancelled token, do not need this, and neither do requests that worked: an older server
     * can still do what it was asked.
     */
    readonly fail: (server: string, reason: string) => Effect.Effect<never, CliFailure>
  }
>()("artiflow/Compatibility") {
  /** Wraps the HTTP client, so that no request can leave without the number of this CLI. */
  static readonly layer = Layer.effectContext(
    Effect.gen(function* () {
      const http = yield* HttpClient.HttpClient
      const evidence = yield* Ref.make<Evidence>("none")
      const check = Effect.fnUntraced(function* (response: HttpClientResponse.HttpClientResponse) {
        const shown = yield* Ref.updateAndGet(evidence, (current) => consider(current, response))
        if (shown !== "newer" && shown !== "older") return response
        // Failing here means that nobody tries to read an answer that may have another meaning in another version.
        return yield* new HttpClientError.HttpClientError({
          reason: new HttpClientError.StatusCodeError({ request: response.request, response }),
        })
      })
      const client = http.pipe(
        HttpClient.mapRequest(HttpClientRequest.setHeader(COMPATIBILITY_HEADER, String(COMPATIBILITY_NUMBER))),
        HttpClient.transformResponse(Effect.flatMap(check)),
      )
      const fail = Effect.fnUntraced(function* (server: string, reason: string) {
        return yield* new CliFailure({ reason: explain(yield* Ref.get(evidence), server, reason) })
      })
      return Context.make(HttpClient.HttpClient, client).pipe(Context.add(Compatibility, Compatibility.of({ fail })))
    }),
  )
}
