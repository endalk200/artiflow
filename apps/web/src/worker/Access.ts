import { type CliToken, CliTokenNotFound } from "@artiflow/contract"
import type { D1Database } from "@cloudflare/workers-types"
import { D1Client } from "@effect/sql-d1"
import { Clock, Context, Effect, Layer, Schema } from "effect"
import type { Headers as RequestHeaders } from "effect/http"
import type { SqlError } from "effect/sql"
import { type Auth, makeAuth } from "./auth.ts"

/** Who is calling: the owner in a browser, one of the owner's CLIs, or anyone else. */
export type Caller = "browser" | "cli" | "anyone"

export class AuthError extends Schema.TaggedError<AuthError, { readonly brand: unique symbol }>()("AuthError", {
  cause: Schema.Defect(),
}) {}

const TokenRow = Schema.Struct({
  id: Schema.String,
  name: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  expiresAt: Schema.String,
})
const decodeTokens = Schema.decodeUnknownEffect(Schema.Array(TokenRow))

const bearerToken = (headers: RequestHeaders.Headers) => /^Bearer (\S+)$/i.exec(headers["authorization"] ?? "")?.[1]

/**
 * The origin of a request that a page of this Artiflow sent, or undefined.
 *
 * Artifacts are served from the same host. Their sandbox gives them the origin "null", so this check is what stops an
 * artifact's scripts from acting with the owner's cookie, even if a browser were to attach it.
 */
const ownOrigin = (headers: RequestHeaders.Headers): string | undefined => {
  const origin = headers["origin"]
  if (origin === undefined || !URL.canParse(origin)) return undefined
  return new URL(origin).host === headers["host"] ? origin : undefined
}

export class Access extends Context.Service<
  Access,
  {
    readonly identify: (headers: RequestHeaders.Headers) => Effect.Effect<Caller, AuthError | SqlError.SqlError>
    readonly listCliTokens: Effect.Effect<ReadonlyArray<CliToken>, SqlError.SqlError | Schema.SchemaError>
    readonly cancelCliToken: (id: string) => Effect.Effect<void, CliTokenNotFound | SqlError.SqlError>
    /** Cancels the CLI token that the request itself carries, if there is one. */
    readonly cancelOwnCliToken: (headers: RequestHeaders.Headers) => Effect.Effect<void, SqlError.SqlError>
    /** Removes expired device codes and sessions, which Better Auth deletes only when somebody uses them again. */
    readonly cleanUp: Effect.Effect<void, SqlError.SqlError>
    /** Handles Better Auth's own endpoints: sign-in, sign-out and device login. */
    readonly handleAuthRequest: (request: Request) => Effect.Effect<Response, AuthError>
  }
>()("@artiflow/web/Access") {
  static readonly layer = (options: { readonly database: D1Database; readonly ownerSecret: string }) =>
    Layer.effect(
      Access,
      Effect.gen(function* () {
        const sql = yield* D1Client.D1Client

        // An installation usually has one origin, but it can also be reached through a custom domain.
        let cached: { readonly origin: string; readonly auth: Auth } | undefined
        const authFor = (origin: string) =>
          Effect.try({
            try: () => {
              if (cached?.origin !== origin) cached = { origin, auth: makeAuth({ ...options, origin }) }
              return cached.auth
            },
            catch: (cause) => new AuthError({ cause }),
          })

        const isoNow = Effect.map(Clock.currentTimeMillis, (now) => new Date(now).toISOString())

        const identify = Effect.fn("Access.identify")(function* (
          headers: RequestHeaders.Headers,
        ): Effect.fn.Return<Caller, AuthError | SqlError.SqlError> {
          if (headers["authorization"] !== undefined) {
            const token = bearerToken(headers)
            if (token === undefined) return "anyone"
            const rows = yield* sql`
              SELECT id FROM session WHERE token = ${token} AND kind = 'cli' AND expiresAt > ${yield* isoNow}`
            return rows.length > 0 ? "cli" : "anyone"
          }
          const origin = ownOrigin(headers)
          if (origin === undefined || headers["cookie"] === undefined) return "anyone"
          const auth = yield* authFor(origin)
          const session = yield* Effect.tryPromise({
            try: () =>
              auth.api.getSession({
                headers: new Headers({ cookie: headers["cookie"] ?? "" }),
                query: { disableRefresh: true },
              }),
            catch: (cause) => new AuthError({ cause }),
          })
          return session?.session.kind === "browser" ? "browser" : "anyone"
        })

        const listCliTokens = Effect.gen(function* () {
          const rows = yield* sql`
            SELECT id, name, createdAt, expiresAt FROM session
            WHERE kind = 'cli' AND expiresAt > ${yield* isoNow} ORDER BY createdAt DESC`
          return (yield* decodeTokens(rows)).map((row) => ({
            id: row.id,
            name: row.name ?? "Unnamed CLI",
            createdAt: Date.parse(row.createdAt),
            expiresAt: Date.parse(row.expiresAt),
          }))
        }).pipe(Effect.withSpan("Access.listCliTokens"))

        const cancelCliToken = Effect.fn("Access.cancelCliToken")(function* (id: string) {
          const cancelled = yield* sql`DELETE FROM session WHERE id = ${id} AND kind = 'cli' RETURNING id`
          if (cancelled.length === 0) return yield* new CliTokenNotFound({ id })
        })

        const cancelOwnCliToken = Effect.fn("Access.cancelOwnCliToken")(function* (headers: RequestHeaders.Headers) {
          const token = bearerToken(headers)
          if (token !== undefined) yield* sql`DELETE FROM session WHERE token = ${token} AND kind = 'cli'`
        })

        const cleanUp = Effect.gen(function* () {
          const now = yield* isoNow
          yield* sql.batch([
            sql`DELETE FROM deviceCode WHERE expiresAt < ${now}`,
            sql`DELETE FROM session WHERE expiresAt < ${now}`,
          ])
        }).pipe(Effect.withSpan("Access.cleanUp"))

        const handleAuthRequest = Effect.fn("Access.handleAuthRequest")(function* (request: Request) {
          const auth = yield* authFor(new URL(request.url).origin)
          return yield* Effect.tryPromise({
            try: () => auth.handler(request),
            catch: (cause) => new AuthError({ cause }),
          })
        })

        return Access.of({ identify, listCliTokens, cancelCliToken, cancelOwnCliToken, cleanUp, handleAuthRequest })
      }),
    )
}
