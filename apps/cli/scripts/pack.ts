/**
 * Packs the CLI as npm would publish it, and checks that package: its files, its dependencies, and that it runs after a
 * normal installation. Give a folder to keep the package there.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Schema } from "effect"

const FILES = ["LICENSE", "README.md", "dist/bin.js", "package.json"]

const Packed = Schema.Struct({
  filename: Schema.String,
  version: Schema.String,
  files: Schema.Array(Schema.Struct({ path: Schema.String })),
})
// npm 12 answers with an object that is keyed by package name, and older versions with an array.
const decodePacked = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Union([Schema.Array(Packed), Schema.Record(Schema.String, Packed)])),
)
const decodeManifest = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)))
const decodeScripts = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.String))

const cliRoot = resolve(import.meta.dirname, "..")
const temporary = mkdtempSync(join(tmpdir(), "artiflow-pack-"))
const run = (cwd: string, command: string, ...args: ReadonlyArray<string>) =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim()

const check = (holds: boolean, problem: string) => {
  if (!holds) throw new Error(problem)
}

try {
  const output = resolve(process.argv[2] ?? join(temporary, "package"))
  mkdirSync(output, { recursive: true })

  run(cliRoot, "bun", "run", "build")
  const [packed] = Object.values(decodePacked(run(cliRoot, "npm", "pack", "--json", "--pack-destination", output)))
  if (packed === undefined) throw new Error("npm packed nothing")
  const files = packed.files.map(({ path }) => path).toSorted((a, b) => (a < b ? -1 : 1))
  check(files.join() === FILES.join(), `The package has other files than expected: ${files.join(", ")}`)

  const home = join(temporary, "installed")
  mkdirSync(home)
  writeFileSync(join(home, "package.json"), "{}")
  run(home, "npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", join(output, packed.filename))
  // Read from the installed package, because that is what people get.
  const manifest = decodeManifest(readFileSync(join(home, "node_modules/artiflow/package.json"), "utf8"))
  const scripts = decodeScripts(manifest["scripts"] ?? {})
  check(manifest["version"] === packed.version, `The package says that it is version ${String(manifest["version"])}`)
  // Everything is bundled, so that nothing else is downloaded onto the computers of the people who install the CLI.
  // And publishConfig could change where the release workflow publishes to.
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "publishConfig"]) {
    check(manifest[field] === undefined, `The package must not have ${field}`)
  }
  for (const script of ["preinstall", "install", "postinstall"]) {
    check(scripts[script] === undefined, `The package must not run a script when people install it: ${script}`)
  }

  const bin = join(home, "node_modules/.bin/artiflow")
  const version = run(home, bin, "--version")
  check(version === `artiflow v${packed.version}`, `The installed CLI says that it is "${version}"`)
  check(run(home, bin, "--help").includes("publish"), "The installed CLI does not explain its commands")

  console.log(`${packed.filename} has the expected files and runs on Node.js ${process.versions.node}`)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
