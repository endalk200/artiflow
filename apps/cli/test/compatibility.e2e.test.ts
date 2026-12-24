import { execFile, spawn } from "node:child_process"
import { createServer } from "node:http"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { COMPATIBILITY_HEADER, COMPATIBILITY_NUMBER } from "@artiflow/contract"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const cliRoot = new URL("..", import.meta.url).pathname
let folder: string
let bin: string
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "artiflow-compatibility-"))
  bin = join(folder, "bin.js")
  await promisify(execFile)("bun", ["build", "src/bin.ts", "--target=node", `--outfile=${bin}`], { cwd: cliRoot })
  await writeFile(join(folder, "a.txt"), "a")
  await mkdir(join(folder, "many"))
  for (const name of ["a.txt", "b.txt", "c.txt", "refused.txt"]) await writeFile(join(folder, "many", name), name)
})
afterAll(() => rm(folder, { recursive: true, force: true }))

interface Answer {
  /** The number the server states, or undefined for a server from before the number existed. */
  readonly number: number | undefined
  readonly status?: number
  /** How a call ends, for an answer that is not a refusal. */
  readonly exit?: unknown
}

const NEWER = COMPATIBILITY_NUMBER + 1
const OLDER = COMPATIBILITY_NUMBER - 1
const refusal = (number: number): Answer => ({ number, status: 409 })
const success = (value?: unknown) => ({ _tag: "Success", value })
const defect = { _tag: "Failure", cause: [{ _tag: "Die", defect: "Unknown request tag" }] }

/** Runs one command against a stand-in for a server of another version. */
const against = async (
  answerTo: (path: string) => Answer,
  args: ReadonlyArray<string>,
  environment = async (origin: string): Promise<Record<string, string>> => ({
    ARTIFLOW_CONFIG_DIR: folder,
    ARTIFLOW_URL: origin,
    // A login is for a CLI that has no token yet.
    ...(args.includes("login") ? {} : { ARTIFLOW_TOKEN: "token" }),
  }),
) => {
  const received: Array<string | undefined> = []
  const server = createServer((request, response) => {
    let body = ""
    request.on("data", (chunk) => (body += String(chunk)))
    request.on("end", () => {
      received.push(request.headers[COMPATIBILITY_HEADER]?.toString())
      const { number, status = 200, exit } = answerTo(request.url ?? "")
      if (number !== undefined) response.setHeader(COMPATIBILITY_HEADER, String(number))
      response.statusCode = status
      if (exit === undefined) return response.end(status === 204 ? undefined : "not for a machine to read")
      response.setHeader("content-type", "application/json")
      const { id } = [JSON.parse(body) as { id: string }].flat()[0] ?? { id: "" }
      return response.end(JSON.stringify([{ _tag: "Exit", requestId: id, exit }]))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const env = { PATH: process.env["PATH"] ?? "", ...(await environment(origin)) }
  const result = await new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const child = spawn(process.execPath, [bin, ...args.map((arg) => arg.replace("<server>", origin))], {
      cwd: folder,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    let err = ""
    child.stdout.on("data", (chunk) => (out += String(chunk)))
    child.stderr.on("data", (chunk) => (err += String(chunk)))
    child.on("close", (code) => resolve({ code, out, err }))
  })
  server.close()
  return { ...result, received }
}

const UPDATE_CLI = "npm install --global artiflow@latest"
const UPDATE_SERVER = "https://github.com/endalk200/artiflow#update-artiflow"
const ID = "a".repeat(24)

describe.concurrent.each([
  ["list", ["list"]],
  ["publish", ["publish", "a.txt"]],
  ["publish --artifact", ["publish", "a.txt", "--artifact", ID]],
  ["delete", ["delete", ID, "--yes"]],
  ["auth status", ["auth", "status"]],
  ["auth login", ["auth", "login", "<server>", "--no-browser"]],
])("%s", (_, args) => {
  it("says to update the CLI when the server is newer", async () => {
    const { code, err, received } = await against(() => refusal(NEWER), args)
    expect([code, err]).toEqual([1, expect.stringContaining(UPDATE_CLI)])
    expect(err).not.toContain(UPDATE_SERVER)
    expect(received).toEqual([String(COMPATIBILITY_NUMBER)])
  })

  it("says to update the server when the server is older", async () => {
    const { code, err } = await against(() => refusal(OLDER), args)
    expect([code, err]).toEqual([1, expect.stringContaining(UPDATE_SERVER)])
    expect(err).not.toContain(UPDATE_CLI)
  })
})

it.concurrent("explains a server from before the number existed, when a call fails there", async () => {
  const { code, err } = await against(() => ({ number: undefined, exit: defect }), ["list"])
  expect([code, err]).toEqual([1, expect.stringContaining(UPDATE_SERVER)])
  // The address can also be wrong, which looks the same from here.
  expect(err).toContain("Check the address")
})

it.concurrent("reports success when an old server did what was asked", async () => {
  const { code, out } = await against(() => ({ number: undefined, exit: success(null) }), ["delete", ID, "--yes"])
  expect([code, out]).toEqual([0, expect.stringContaining(`Deleted ${ID}`)])
})

it.concurrent("does not blame the versions when something else fails", async () => {
  for (const answer of [
    { number: undefined, status: 502 },
    { number: undefined, status: 429 },
    { number: COMPATIBILITY_NUMBER, exit: defect },
    // The answer of a server from before the number existed is clear by itself.
    { number: undefined, exit: { _tag: "Failure", cause: [{ _tag: "Fail", error: { _tag: "Unauthorized" } }] } },
  ]) {
    const { code, err } = await against(() => answer, ["list"])
    expect(code).toBe(1)
    expect(err).not.toMatch(/npm install|#update-artiflow/)
  }
})

it.concurrent("recognizes a different number even when the rest of the answer looks fine", async () => {
  const listed = await against(
    () => ({ number: NEWER, status: 409, exit: success({ artifacts: [], nextCursor: null }) }),
    ["list"],
  )
  expect([listed.code, listed.err]).toEqual([1, expect.stringContaining(UPDATE_CLI)])
})

describe.concurrent("an upload that fails", () => {
  const begun: Answer = { number: COMPATIBILITY_NUMBER, exit: success({ id: ID, revision: 1 }) }

  it("is explained by the server that was updated in the middle of a publish", async () => {
    const { code, err } = await against(
      (path) => (path.startsWith("/api/uploads/") ? refusal(NEWER) : begun),
      ["publish", "a.txt"],
    )
    expect([code, err]).toEqual([1, expect.stringContaining(UPDATE_CLI)])
  })

  it("is explained by its own answer, not by that of another upload", async () => {
    const { code, err } = await against(
      (path) =>
        path.endsWith("/refused.txt")
          ? refusal(NEWER)
          : path.startsWith("/api/uploads/")
            ? { number: COMPATIBILITY_NUMBER, status: 204 }
            : begun,
      ["publish", "many"],
    )
    expect([code, err]).toEqual([1, expect.stringContaining(UPDATE_CLI)])
  })

  it("does not blame a server that has already shown that it fits", async () => {
    // For example, a firewall in front of the server that does not like the file.
    const { code, err } = await against(
      (path) => (path.startsWith("/api/uploads/") ? { number: undefined, status: 403 } : begun),
      ["publish", "a.txt"],
    )
    expect([code, err]).toEqual([1, expect.stringContaining("Could not upload a.txt")])
  })
})

it.concurrent.each([
  ["newer", refusal(NEWER), UPDATE_CLI],
  ["from before the number existed", { number: undefined, exit: defect }, UPDATE_SERVER],
] as const)(
  "disconnects from a server that is %s, and says why its token is still valid",
  async (_, answer, advice) => {
    const config = await mkdtemp(join(folder, "logout-"))
    const saved = join(config, "connection.json")
    const { code, out, err } = await against(
      () => answer,
      ["auth", "logout"],
      async (origin) => {
        await writeFile(saved, JSON.stringify({ server: origin, token: "token" }))
        return { ARTIFLOW_CONFIG_DIR: config }
      },
    )
    expect([code, out]).toEqual([0, expect.stringContaining("Disconnected")])
    expect(err).toContain(advice)
    expect(err).toContain("Cancel it on the CLI tokens page")
    await expect(readFile(saved, "utf8")).rejects.toThrow(/ENOENT/)
  },
)
