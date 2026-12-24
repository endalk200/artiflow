import { CLI_CLIENT_PREFIX } from "@artiflow/contract"
import { Console, Effect, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { CliFailure } from "./CliFailure.ts"
import { Compatibility } from "./Compatibility.ts"

const DeviceCode = Schema.Struct({
  device_code: Schema.String,
  user_code: Schema.String.pipe(Schema.check(Schema.isPattern(/^[A-Z0-9]{4,32}$/))),
  expires_in: Schema.Finite,
  interval: Schema.Finite,
})

const TokenAnswer = Schema.Union([
  Schema.Struct({ access_token: Schema.NonEmptyString }),
  Schema.Struct({ error: Schema.String }),
])

const openBrowser = (url: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const [command, ...args] =
      process.platform === "darwin"
        ? ["open", url]
        : process.platform === "win32"
          ? ["rundll32", "url.dll,FileProtocolHandler", url]
          : ["xdg-open", url]
    yield* spawner.exitCode(ChildProcess.make(command ?? "", args, { stdout: "ignore", stderr: "ignore" }))
  }).pipe(Effect.ignore)

const displayCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code)

/** Asks the owner to approve this CLI in a browser, and waits for the CLI token. */
export const deviceLogin = Effect.fn("deviceLogin")(function* (options: {
  readonly server: string
  readonly name: string
  readonly openBrowser: boolean
}) {
  const http = yield* HttpClient.HttpClient
  const compatibility = yield* Compatibility
  const clientId = `${CLI_CLIENT_PREFIX}${options.name}`
  const unreachable = () => compatibility.fail(options.server, `Could not reach an Artiflow at ${options.server}`)
  const post = (path: string, body: unknown) =>
    HttpClientRequest.post(`${options.server}/api/auth${path}`).pipe(
      HttpClientRequest.bodyJsonUnsafe(body),
      http.execute,
    )

  const code = yield* post("/device/code", { client_id: clientId }).pipe(
    Effect.catch(unreachable),
    Effect.tap((response) =>
      response.status === 429
        ? Effect.fail(new CliFailure({ reason: "Too many attempts. Wait a minute, then try again." }))
        : Effect.void,
    ),
    Effect.flatMap((response) =>
      HttpClientResponse.filterStatusOk(response).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(DeviceCode)),
        Effect.catch(() =>
          compatibility.fail(
            options.server,
            `${options.server} answered, but not like an Artiflow (${response.status})`,
          ),
        ),
      ),
    ),
  )
  // Built here instead of taken from the answer, so that a wrong server cannot make this computer open another address.
  const approvalPage = `${options.server}/connect?user_code=${code.user_code}`

  yield* Console.error(`Approve this CLI in your browser:\n\n  ${approvalPage}\n`)
  yield* Console.error(`Check that the page shows this code: ${displayCode(code.user_code)}\n`)
  if (options.openBrowser) yield* openBrowser(approvalPage)

  let waitSeconds = code.interval
  const poll = Effect.gen(function* () {
    while (true) {
      yield* Effect.sleep(waitSeconds * 1000)
      const answer = yield* post("/device/token", {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: code.device_code,
        client_id: clientId,
      }).pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(TokenAnswer)), Effect.catch(unreachable))
      if ("access_token" in answer) return Redacted.make(answer.access_token)
      if (answer.error === "slow_down") waitSeconds += 5
      else if (answer.error === "access_denied") {
        return yield* new CliFailure({ reason: "The request was denied in the browser" })
      } else if (answer.error !== "authorization_pending") {
        return yield* new CliFailure({ reason: "The code has expired. Run the command again." })
      }
    }
  })
  return yield* poll.pipe(
    Effect.timeoutOrElse({
      duration: code.expires_in * 1000,
      orElse: () => new CliFailure({ reason: "The code has expired. Run the command again." }),
    }),
  )
})
