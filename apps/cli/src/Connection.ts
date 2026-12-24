import { homedir } from "node:os"
import { Config, Context, Effect, FileSystem, Layer, Option, Path, Redacted, Schema } from "effect"
import { CliFailure } from "./CliFailure.ts"

export interface Connection {
  readonly server: string
  readonly token: Redacted.Redacted
}

const StoredConnection = Schema.fromJsonString(Schema.Struct({ server: Schema.String, token: Schema.NonEmptyString }))

const isLocal = (hostname: string) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname)

/** Turns what someone typed into the origin of an Artiflow. */
export const parseServer = (input: string) =>
  Effect.suspend(() => {
    const text = /^https?:\/\//i.test(input) ? input : `https://${input}`
    if (!URL.canParse(text)) return new CliFailure({ reason: `"${input}" is not a valid address` })
    const url = new URL(text)
    if (url.protocol === "http:" && !isLocal(url.hostname)) {
      return new CliFailure({
        reason: "Use an https:// address, because http:// would send your CLI token unprotected",
      })
    }
    return Effect.succeed(url.origin)
  })

const notConnected = new CliFailure({
  reason: "This CLI is not connected. Run: artiflow auth login <the address of your Artiflow>",
})

/** Which Artiflow this CLI talks to, and the CLI token it uses there. */
export class Connections extends Context.Service<
  Connections,
  {
    readonly current: Effect.Effect<Connection, CliFailure>
    /** The connection that `artiflow auth login` saved, whatever the environment says. */
    readonly saved: Effect.Effect<Connection, CliFailure>
    readonly usesEnvironmentToken: boolean
    /** The address to suggest or use when none is given. */
    readonly knownServer: Effect.Effect<Option.Option<string>, CliFailure>
    readonly save: (connection: Connection) => Effect.Effect<void, CliFailure>
    readonly forget: Effect.Effect<void, CliFailure>
  }
>()("artiflow/Connections") {
  static readonly layer = Layer.effect(
    Connections,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* Config.String("ARTIFLOW_CONFIG_DIR").pipe(
        Config.withDefault(path.join(homedir(), ".artiflow")),
      )
      const envServer = yield* Config.option(Config.String("ARTIFLOW_URL"))
      const envToken = yield* Config.option(Config.Redacted("ARTIFLOW_TOKEN"))
      const file = path.join(directory, "connection.json")

      const cannot = (action: string) => () => new CliFailure({ reason: `Could not ${action} ${file}` })

      const stored = Effect.gen(function* () {
        if (!(yield* fs.exists(file).pipe(Effect.mapError(cannot("read"))))) return Option.none()
        const text = yield* fs.readFileString(file).pipe(Effect.mapError(cannot("read")))
        const { server, token } = yield* Schema.decodeEffect(StoredConnection)(text).pipe(
          Effect.mapError(cannot("understand")),
        )
        return Option.some<Connection>({ server, token: Redacted.make(token) })
      })

      const knownServer = Effect.gen(function* () {
        if (Option.isSome(envServer)) return Option.some(yield* parseServer(envServer.value))
        return Option.map(yield* stored, (connection) => connection.server)
      })

      const saved = Effect.gen(function* () {
        const connection = yield* stored
        return Option.isSome(connection) ? connection.value : yield* notConnected
      })

      const current = Effect.gen(function* () {
        // A token belongs to one Artiflow and must never be sent to another, so a token from the environment needs an
        // address from the environment, and a saved token works only with the address it was saved with.
        if (Option.isSome(envToken)) {
          if (Option.isSome(envServer)) return { server: yield* parseServer(envServer.value), token: envToken.value }
          return yield* new CliFailure({ reason: "ARTIFLOW_TOKEN is set, so set ARTIFLOW_URL to its Artiflow as well" })
        }
        const connection = yield* saved
        if (Option.isSome(envServer) && (yield* parseServer(envServer.value)) !== connection.server) {
          return yield* notConnected
        }
        return connection
      })

      const save = Effect.fn("Connections.save")(
        function* ({ server, token }: Connection) {
          const text = yield* Schema.encodeEffect(StoredConnection)({ server, token: Redacted.value(token) })
          yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 })
          // Written beside the target and renamed, so the token is never in a file that others can read.
          const temporary = `${file}.${process.pid}`
          yield* fs.writeFileString(temporary, text, { mode: 0o600 })
          yield* fs.rename(temporary, file)
        },
        Effect.mapError(cannot("write")),
      )

      const forget = fs.remove(file, { force: true }).pipe(Effect.mapError(cannot("remove")))

      return Connections.of({
        current,
        saved,
        usesEnvironmentToken: Option.isSome(envToken),
        knownServer,
        save,
        forget,
      })
    }),
  )
}
