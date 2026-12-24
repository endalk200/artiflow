import { Schema } from "effect"
import { CliError } from "effect/cli"

/** A problem the person or agent running the CLI can understand and act on. */
export class CliFailure extends Schema.TaggedError<CliFailure, { readonly brand: unique symbol }>()("CliFailure", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
  override get [CliError.userMessage]() {
    return this.reason
  }
}
