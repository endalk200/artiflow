import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { CLI_CLIENT_PREFIX } from "@artiflow/contract"
import type { D1Database } from "@cloudflare/workers-types"
import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { APIError, createAuthEndpoint } from "better-auth/api"
import { setSessionCookie } from "better-auth/cookies"
import { deviceAuthorization } from "better-auth/plugins"
import { Schema } from "effect"

const DAY_IN_SECONDS = 24 * 60 * 60
const CLI_TOKEN_LIFETIME_DAYS = 365
const MIN_SECRET_LENGTH = 16
const OWNER_EMAIL = "owner@artiflow.invalid"

const sha256 = (value: string) => createHash("sha256").update(value).digest()

const SignInBody = Schema.toStandardSchemaV1(
  Schema.Struct({ secret: Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(1000))) }),
)

/** Signs the single owner in with the owner secret, creating the owner's record on first use. */
const ownerSecret = (secret: string) =>
  ({
    id: "owner-secret",
    endpoints: {
      signInOwner: createAuthEndpoint("/owner/sign-in", { method: "POST", body: SignInBody }, async (ctx) => {
        // Hashing first gives both sides the same length, which the constant-time comparison needs.
        if (!timingSafeEqual(sha256(ctx.body.secret), sha256(secret))) {
          throw new APIError("UNAUTHORIZED", { message: "That is not the owner secret" })
        }
        const { internalAdapter } = ctx.context
        const existing = await internalAdapter.findUserByEmail(OWNER_EMAIL)
        const owner =
          existing?.user ??
          (await internalAdapter.createUser(
            { email: OWNER_EMAIL, emailVerified: true, name: "Owner" },
            { method: "owner-secret" },
          ))
        const session = await internalAdapter.createSession(owner.id)
        await setSessionCookie(ctx, { session, user: owner })
        return ctx.json({ signedIn: true })
      }),
    },
  }) satisfies BetterAuthPlugin

const isCliClient = (clientId: string) =>
  clientId.startsWith(CLI_CLIENT_PREFIX) && clientId.length > CLI_CLIENT_PREFIX.length && clientId.length <= 120

export interface AuthOptions {
  readonly database: D1Database
  readonly ownerSecret: string
  readonly origin: string
}

export const makeAuth = (options: AuthOptions) => {
  if (options.ownerSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(`ARTIFLOW_OWNER_SECRET must have at least ${MIN_SECRET_LENGTH} characters`)
  }
  return betterAuth({
    appName: "Artiflow",
    baseURL: options.origin,
    basePath: "/api/auth",
    trustedOrigins: [options.origin],
    // Derived so that an installation has one secret to manage. Changing the owner secret also ends browser sessions.
    secret: createHmac("sha256", options.ownerSecret).update("artiflow session signing key v1").digest("hex"),
    database: options.database,
    telemetry: { enabled: false },
    advanced: { cookiePrefix: "artiflow", ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    session: {
      expiresIn: 30 * DAY_IN_SECONDS,
      additionalFields: {
        kind: { type: "string", required: true, defaultValue: "browser", input: false },
        name: { type: "string", required: false, input: false },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        "/owner/sign-in": { window: 60, max: 5 },
        // The default of 5 lookups per 10 minutes would block an owner who reloads the approval page.
        "/device": { window: 60, max: 20 },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // A session that comes from device login is a CLI token: it is listed, named, and cancelled separately.
          before: async (session, ctx) => {
            if (ctx?.path !== "/device/token") return
            const clientId = String(ctx.body.client_id)
            return {
              data: {
                ...session,
                kind: "cli",
                name: clientId.slice(CLI_CLIENT_PREFIX.length),
                expiresAt: new Date(Date.now() + CLI_TOKEN_LIFETIME_DAYS * DAY_IN_SECONDS * 1000),
              },
            }
          },
        },
      },
    },
    // The bearer plugin is left out on purpose. Without it, a CLI token cannot call these endpoints, so an agent that
    // holds one cannot approve another CLI.
    plugins: [
      deviceAuthorization({
        expiresIn: "10m",
        interval: "5s",
        verificationUri: "/connect",
        validateClient: isCliClient,
      }),
      ownerSecret(options.ownerSecret),
    ],
  })
}

export type Auth = ReturnType<typeof makeAuth>
