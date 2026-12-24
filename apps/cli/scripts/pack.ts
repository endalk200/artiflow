/**
 * Packs the CLI as npm would publish it, and checks that package: its files, its dependencies, and that it runs after a
 * normal installation. Give a folder to keep the package there.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const FILES = ["LICENSE", "README.md", "dist/bin.js", "package.json"]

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
  // npm 12 answers with an object that is keyed by package name, and older versions with an array.
  const answer = JSON.parse(run(cliRoot, "npm", "pack", "--json", "--pack-destination", output)) as object
  const [packed] = Object.values(answer) as ReadonlyArray<{
    readonly filename: string
    readonly version: string
    readonly files: ReadonlyArray<{ readonly path: string }>
  }>
  if (packed === undefined) throw new Error("npm packed nothing")
  const files = packed.files.map(({ path }) => path).toSorted((a, b) => (a < b ? -1 : 1))
  check(files.join() === FILES.join(), `The package has other files than expected: ${files.join(", ")}`)

  // Everything is bundled, so that nothing else is downloaded onto the computers of the people who install the CLI.
  const manifest = JSON.parse(readFileSync(join(cliRoot, "package.json"), "utf8")) as Record<string, unknown>
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    check(manifest[field] === undefined, `The package must not have ${field}`)
  }

  const home = join(temporary, "installed")
  mkdirSync(home)
  writeFileSync(join(home, "package.json"), "{}")
  run(home, "npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", join(output, packed.filename))
  const bin = join(home, "node_modules/.bin/artiflow")
  const version = run(home, bin, "--version")
  check(version === `artiflow v${packed.version}`, `The installed CLI says that it is "${version}"`)
  check(run(home, bin, "--help").includes("publish"), "The installed CLI does not explain its commands")

  console.log(`${packed.filename} has the expected files and runs on Node.js ${process.versions.node}`)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
