import { Effect, type Schema } from "effect"
import type { SqlError } from "effect/sql"
import type { AuthError } from "./Access.ts"
import type { StorageError } from "./Storage.ts"

type InternalError = SqlError.SqlError | StorageError | AuthError | Schema.SchemaError

const INTERNAL_TAGS: ReadonlySet<string> = new Set<InternalError["_tag"]>([
  "SqlError",
  "StorageError",
  "AuthError",
  "SchemaError",
])

const isInternal = <E extends { readonly _tag: string }>(error: E): error is Extract<E, InternalError> =>
  INTERNAL_TAGS.has(error._tag)

/**
 * Turns database, storage and sign-in failures into defects, because a caller cannot act on them. The details go to
 * the log and never into a response.
 */
export const hideInternals = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catchIf(isInternal, (error) =>
      Effect.logError("Request failed", error).pipe(Effect.andThen(Effect.die("Something went wrong in Artiflow"))),
    ),
  )
