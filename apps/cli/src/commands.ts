import { hostname } from "node:os"
import { ArtifactId, artifactLinkPath, contentLinkPath, SearchText, SourceText, Tag, Title } from "@artiflow/contract"
import { Console, Effect, Option, Redacted, Schema } from "effect"
import { Argument, Command, Flag, Prompt } from "effect/cli"
import { connect, connectTo, explainFailures, publish as publishArtifact } from "./Artiflow.ts"
import { CliFailure } from "./CliFailure.ts"
import { Connections, parseServer } from "./Connection.ts"
import { deviceLogin } from "./deviceLogin.ts"
import { chooseEntry, chooseTitle, collectFiles } from "./files.ts"
import { detectSource } from "./source.ts"

const json = Flag.Boolean("json").pipe(Flag.withDescription("Print the result as JSON"), Flag.withDefault(false))

const printJson = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

/** Accepts an id, an artifact link, or a content link. */
export const parseArtifactReference = (input: string) => {
  const id = /^[0-9A-Za-z]{24}$/.exec(input)?.[0] ?? /\/[ac]\/([0-9A-Za-z]{24})(?:[@/?#]|$)/.exec(input)?.[1]
  return id === undefined
    ? Effect.fail(new CliFailure({ reason: `"${input}" is not an artifact id or link` }))
    : Effect.succeed(ArtifactId.make(id))
}

const publish = Command.make(
  "publish",
  {
    path: Argument.String("path").pipe(Argument.withDescription("The file or folder to publish")),
    artifact: Flag.String("artifact").pipe(
      Flag.withAlias("a"),
      Flag.withDescription(
        "The id or link of an artifact to revise. Its link stays the same and shows the new content",
      ),
      Flag.optional,
    ),
    title: Flag.String("title").pipe(
      Flag.withAlias("t"),
      Flag.withDescription(
        "The title. The default is the page's own title, then the file or folder name. A revision keeps the title it has",
      ),
      Flag.withSchema(Title),
      Flag.optional,
    ),
    entry: Flag.String("entry").pipe(
      Flag.withDescription("The file a folder opens with. The default is index.html"),
      Flag.optional,
    ),
    tags: Flag.String("tag").pipe(
      Flag.withDescription("A tag to find the artifact by. Repeat it to add more. A revision keeps the tags it has"),
      Flag.withSchema(Tag),
      Flag.atLeast(0),
    ),
    noSource: Flag.Boolean("no-source").pipe(
      Flag.withDescription("Do not record the repository, branch and folder name. A revision never changes them"),
      Flag.withDefault(false),
    ),
    json,
  },
  Effect.fn(function* (input) {
    const id = Option.isSome(input.artifact) ? yield* parseArtifactReference(input.artifact.value) : undefined
    const collected = yield* collectFiles(input.path)
    const entry = yield* chooseEntry(collected, input.entry)
    if (collected.skipped.length > 0) {
      yield* Console.error(`Skipped hidden files, dependencies and links: ${collected.skipped.join(", ")}`)
    }
    const content = { entry: entry?.path ?? null, files: collected.files, tags: input.tags }
    const { server, artifact } = yield* publishArtifact(
      id === undefined
        ? {
            ...content,
            title: yield* chooseTitle(collected, entry, input.title),
            source: input.noSource ? {} : yield* detectSource,
          }
        : { ...content, id, ...(Option.isSome(input.title) ? { title: input.title.value } : {}) },
    )
    const url = `${server}${artifactLinkPath(artifact.id)}`
    const contentUrl = artifact.entry === null ? null : `${server}${contentLinkPath(artifact.id)}`
    if (input.json) {
      return yield* printJson({
        id: artifact.id,
        revision: artifact.revision,
        title: artifact.title,
        url,
        contentUrl,
      })
    }
    yield* Console.log(url)
    if (contentUrl !== null) yield* Console.log(contentUrl)
  }),
).pipe(
  Command.withDescription("Publish a file or folder as a new artifact or a revision, and print its links"),
  Command.withExamples([
    { command: "artiflow publish report.html", description: "Publish one page" },
    { command: "artiflow publish ./dist --tag design", description: "Publish a folder that has an index.html" },
    { command: "artiflow publish report.html --artifact <link>", description: "Publish a revision, and keep the link" },
  ]),
)

const list = Command.make(
  "list",
  {
    search: Flag.String("search").pipe(
      Flag.withDescription("Only titles that contain this text"),
      Flag.withSchema(SearchText),
      Flag.optional,
    ),
    tag: Flag.String("tag").pipe(Flag.withDescription("Only this tag"), Flag.withSchema(Tag), Flag.optional),
    repository: Flag.String("repo").pipe(
      Flag.withDescription("Only this repository"),
      Flag.withSchema(SourceText),
      Flag.optional,
    ),
    branch: Flag.String("branch").pipe(
      Flag.withDescription("Only this branch"),
      Flag.withSchema(SourceText),
      Flag.optional,
    ),
    directory: Flag.String("directory").pipe(
      Flag.withDescription("Only this folder name"),
      Flag.withSchema(SourceText),
      Flag.optional,
    ),
    json,
  },
  Effect.fn(function* ({ json: asJson, ...filters }) {
    const { server, client } = yield* connect
    const filter = Object.fromEntries(
      Object.entries(filters).flatMap(([name, value]) => (Option.isSome(value) ? [[name, value.value]] : [])),
    )
    const { artifacts, nextCursor } = yield* client
      .ListArtifacts({ filter, cursor: null })
      .pipe(explainFailures(server))
    const rows = artifacts.map((artifact) => ({ ...artifact, url: `${server}${artifactLinkPath(artifact.id)}` }))
    if (asJson) return yield* printJson({ artifacts: rows, hasMore: nextCursor !== null })
    if (rows.length === 0) return yield* Console.log("No artifacts found")
    for (const row of rows) {
      const tags = row.tags.length === 0 ? "" : `  [${row.tags.join(", ")}]`
      yield* Console.log(`${new Date(row.createdAt).toISOString().slice(0, 10)}  ${row.title}${tags}\n  ${row.url}`)
    }
    if (nextCursor !== null) yield* Console.error("\nThese are the latest 50. Use a filter to find older ones.")
  }),
).pipe(Command.withDescription("List your artifacts, the latest revision first"))

const remove = Command.make(
  "delete",
  {
    artifact: Argument.String("artifact").pipe(Argument.withDescription("The artifact's id or link")),
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDescription("Delete without asking"),
      Flag.withDefault(false),
    ),
  },
  Effect.fn(function* ({ artifact, yes }) {
    const id = yield* parseArtifactReference(artifact)
    const { server, client } = yield* connect
    if (!yes) {
      const { title } = yield* client.GetArtifact({ id }).pipe(explainFailures(server))
      if (!process.stdin.isTTY) {
        return yield* new CliFailure({ reason: `Nothing was deleted. To delete "${title}" for good, add --yes` })
      }
      const confirmed = yield* Prompt.run(
        Prompt.Confirm({ message: `Delete "${title}" for good? Its links will stop working.`, initial: false }),
      )
      if (!confirmed) return yield* Console.error("Nothing was deleted")
    }
    yield* client.DeleteArtifact({ id }).pipe(explainFailures(server))
    yield* Console.log(`Deleted ${id}`)
  }),
).pipe(Command.withDescription("Delete an artifact and all its revisions for good"))

const CliName = Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(80)))

const defaultName = () =>
  hostname()
    .replace(/\.local$/, "")
    .slice(0, 80) || "CLI"

const login = Command.make(
  "login",
  {
    server: Argument.String("address").pipe(
      Argument.withDescription("The address of your Artiflow. The default is the one used last"),
      Argument.optional,
    ),
    name: Flag.String("name").pipe(
      Flag.withDescription("The name to show in your list of CLI tokens"),
      Flag.withSchema(CliName),
      Flag.withDefault(defaultName()),
    ),
    noBrowser: Flag.Boolean("no-browser").pipe(
      Flag.withDescription("Print the address without opening it"),
      Flag.withDefault(false),
    ),
    printToken: Flag.Boolean("print-token").pipe(
      Flag.withDescription("Print the CLI token for use as ARTIFLOW_TOKEN elsewhere, and do not save it here"),
      Flag.withDefault(false),
    ),
  },
  Effect.fn(function* (input) {
    const connections = yield* Connections
    if (connections.usesEnvironmentToken && !input.printToken) {
      return yield* new CliFailure({
        reason:
          "ARTIFLOW_TOKEN is set and would still be used after a login. Replace it with a new token, or unset it.",
      })
    }
    const known = Option.isSome(input.server) ? input.server : yield* connections.knownServer
    if (Option.isNone(known)) {
      return yield* new CliFailure({ reason: "Give the address of your Artiflow: artiflow auth login <address>" })
    }
    const server = yield* parseServer(known.value)
    const token = yield* deviceLogin({ server, name: input.name, openBrowser: !input.noBrowser })
    if (input.printToken) return yield* Console.log(Redacted.value(token))
    yield* connections.save({ server, token })
    yield* Console.log(`Connected to ${server}`)
  }),
).pipe(Command.withDescription("Connect this CLI to your Artiflow"))

const status = Command.make(
  "status",
  {},
  Effect.fn(function* () {
    const { server, client } = yield* connect
    const { signedIn } = yield* client.GetSession().pipe(explainFailures(server))
    if (!signedIn) {
      return yield* new CliFailure({
        reason: `${server} no longer accepts this CLI's token. Run: artiflow auth login ${server}`,
      })
    }
    yield* Console.log(`Connected to ${server}`)
  }),
).pipe(Command.withDescription("Check the connection"))

const logout = Command.make(
  "logout",
  {},
  Effect.fn(function* () {
    const connections = yield* Connections
    if (connections.usesEnvironmentToken) {
      return yield* new CliFailure({
        reason: "ARTIFLOW_TOKEN is set. Unset it to disconnect this CLI, or cancel that token on the CLI tokens page.",
      })
    }
    const { server, token } = yield* connections.saved
    const client = yield* connectTo(server, token)
    const problem = yield* client.CancelOwnCliToken().pipe(
      // An already cancelled token needs no cancelling, so only another problem is worth reporting.
      Effect.catchTag("Unauthorized", () => Effect.void),
      explainFailures(server),
      Effect.match({ onSuccess: () => undefined, onFailure: ({ reason }) => reason }),
    )
    yield* connections.forget
    yield* Console.log(`Disconnected from ${server}`)
    if (problem !== undefined) {
      yield* Console.error(`${problem}\nThis CLI's token may still work. Cancel it on the CLI tokens page.`)
    }
  }),
).pipe(Command.withDescription("Disconnect this CLI and cancel its token"))

const auth = Command.make("auth").pipe(
  Command.withDescription("Connect this CLI to your Artiflow"),
  Command.withSubcommands([login, status, logout]),
)

export const artiflow = Command.make("artiflow").pipe(
  Command.withDescription("Publish what you make and get a link"),
  Command.withSubcommands([publish, list, remove, auth]),
)
