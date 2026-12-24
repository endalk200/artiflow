import { Schema } from "effect"
import { expect, it } from "vitest"
import {
  ArtifactId,
  ArtiflowRpcs,
  CLI_CLIENT_PREFIX,
  COMPATIBILITY_HEADER,
  COMPATIBILITY_NUMBER,
  FilePath,
  RevisionNumber,
  RPC_PATH,
  uploadPath,
} from "../src/index.ts"

// A pattern is recorded only when it has the `u` flag. Rules written as functions, such as the one for file paths, are not,
// and neither are the login requests, whose shape Better Auth decides.
const shapeOf = (schema: Schema.Top) => Schema.toJsonSchemaDocument(Schema.toCodecJson(schema))

it("changes only together with a decision about the compatibility number", async () => {
  const api = {
    compatibilityNumber: COMPATIBILITY_NUMBER,
    compatibilityHeader: COMPATIBILITY_HEADER,
    rpcPath: RPC_PATH,
    uploadPath: uploadPath(ArtifactId.make("a".repeat(24)), RevisionNumber.make(1), FilePath.make("folder/a b.txt")),
    cliClientPrefix: CLI_CLIENT_PREFIX,
    calls: Object.fromEntries(
      [...ArtiflowRpcs.requests.values()].map((call) => [
        call._tag,
        {
          payload: shapeOf(call.payloadSchema),
          success: shapeOf(call.successSchema),
          error: shapeOf(call.errorSchema),
          // A caller also receives the errors of the rules about who may call.
          allowedBy: Object.fromEntries(
            [...call.middlewares].map((middleware) => [middleware.key, shapeOf(middleware.error)]),
          ),
        },
      ]),
    ),
  }
  // oxlint-disable-next-line vitest/valid-expect -- Vitest accepts a message, and this one explains what to decide
  await expect(
    `${JSON.stringify(api, null, 2)}\n`,
    [
      "What the CLI and the server send each other has changed.",
      "Would an older CLI or an older server now fail or do the wrong thing? If so, raise COMPATIBILITY_NUMBER.",
      "Then record the new API: cd packages/contract && bunx vitest run -u",
    ].join("\n"),
  ).toMatchFileSnapshot("shared-api.txt")
})
