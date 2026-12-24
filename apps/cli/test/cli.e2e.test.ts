import { execFile, spawn } from "node:child_process"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, it } from "vitest"
import { approveDevice, rpc, signIn, type Credentials } from "../../web/test/api.ts"
import { startWorker } from "../../web/test/startWorker.ts"

const cliRoot = new URL("..", import.meta.url).pathname
let worker: Awaited<ReturnType<typeof startWorker>>
let folder: string
let browser: Credentials
let bin: string

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "artiflow-cli-"))
  bin = join(folder, "bin.js")
  // The built file is what people install, so it is what gets tested.
  await promisify(execFile)("bun", ["build", "src/bin.ts", "--target=node", `--outfile=${bin}`], { cwd: cliRoot })
  await mkdir(join(folder, "site/assets"), { recursive: true })
  await writeFile(join(folder, "site/index.html"), '<title>Weekly report</title><script src="assets/app.js"></script>')
  await writeFile(join(folder, "site/assets/app.js"), "document.body.append('ready')")
  await writeFile(join(folder, "site/.env"), "SECRET=1")
  worker = await startWorker()
  browser = (await signIn(worker.origin)).browser
})
afterAll(async () => {
  await worker?.stop()
  await rm(folder, { recursive: true, force: true })
})

/** Runs the CLI as one computer would: each config folder has its own connection. */
const computer = (config: string) => {
  const start = (args: ReadonlyArray<string>, env: Record<string, string> = {}, onError?: (text: string) => void) =>
    new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const child = spawn(process.execPath, [bin, ...args], {
        cwd: folder,
        env: { PATH: process.env["PATH"] ?? "", ARTIFLOW_CONFIG_DIR: join(folder, config), ...env },
        stdio: ["ignore", "pipe", "pipe"],
      })
      let out = ""
      let err = ""
      child.stdout.on("data", (chunk) => (out += String(chunk)))
      child.stderr.on("data", (chunk) => {
        err += String(chunk)
        onError?.(err)
      })
      child.on("close", (code) => resolve({ code, out: out.trim(), err }))
    })

  const login = (...args: ReadonlyArray<string>) => {
    let approved = false
    return start(["auth", "login", worker.origin, "--no-browser", ...args], {}, (err) => {
      const code = /user_code=([A-Z0-9]+)/.exec(err)?.[1]
      if (code === undefined || approved) return
      approved = true
      void approveDevice(worker.origin, browser, code)
    })
  }
  return { start, login }
}

// Each login waits for a real polling interval, so these run side by side.
it.concurrent("goes from login to a published folder, a list, a delete and a logout", async () => {
  const { start, login } = computer("journey")
  const early = await start(["publish", "site"])
  expect([early.code, early.err]).toEqual([1, expect.stringContaining("artiflow auth login")])

  expect(await login("--name", "test machine")).toMatchObject({ code: 0, out: `Connected to ${worker.origin}` })
  expect((await stat(join(folder, "journey/connection.json"))).mode & 0o777).toBe(0o600)
  expect(await start(["auth", "status"])).toMatchObject({ code: 0 })

  const published = await start(["publish", "site", "--tag", "report", "--tag", "weekly", "--json"])
  expect(published.err).toContain(".env")
  const artifact = JSON.parse(published.out) as { id: string; title: string; url: string; contentUrl: string }
  expect(artifact).toMatchObject({ title: "Weekly report", url: `${worker.origin}/a/${artifact.id}` })
  expect(await (await fetch(artifact.contentUrl)).text()).toContain("Weekly report")
  expect(await (await fetch(`${artifact.contentUrl}assets/app.js`)).text()).toContain("ready")
  expect((await fetch(`${artifact.contentUrl}.env`)).status).toBe(404)

  expect((await start(["list", "--tag", "weekly"])).out).toContain(artifact.url)
  expect((await start(["list", "--tag", "other"])).out).toBe("No artifacts found")

  const unsure = await start(["delete", artifact.url])
  // An agent has to be able to ask its owner about the right artifact.
  expect([unsure.code, unsure.err]).toEqual([1, expect.stringMatching(/"Weekly report".*--yes/)])
  expect((await fetch(artifact.contentUrl)).status).toBe(200)
  expect(await start(["delete", artifact.url, "--yes"])).toMatchObject({ code: 0 })
  expect((await fetch(artifact.contentUrl)).status).toBe(404)

  const saved = JSON.parse(await readFile(join(folder, "journey/connection.json"), "utf8")) as { token: string }
  expect(await start(["auth", "logout"])).toMatchObject({ code: 0, err: "" })
  const tokens = await rpc(worker.origin, browser, (client) => client.ListCliTokens())
  expect(tokens.map((token) => token.name)).not.toContain("test machine")
  const reused = await start(["list"], { ARTIFLOW_URL: worker.origin, ARTIFLOW_TOKEN: saved.token })
  expect([reused.code, reused.err]).toEqual([1, expect.stringContaining("did not accept")])
})

it.concurrent("publishes a revision to an artifact named by id or link, and keeps its title unless told otherwise", async () => {
  const { start, login } = computer("revisions")
  expect((await login("--name", "reviser")).code).toBe(0)
  const publishJson = async (...args: ReadonlyArray<string>) => {
    const { code, out, err } = await start(["publish", ...args, "--json"])
    expect([code, err]).toEqual([0, expect.not.stringContaining("ERROR")])
    return JSON.parse(out) as { id: string; revision: number; title: string; url: string; contentUrl: string }
  }
  await writeFile(join(folder, "draft.html"), "<title>Draft</title>one")
  await writeFile(join(folder, "final.html"), "<title>The page's own title</title>two")
  const first = await publishJson("draft.html", "--title", "Q3 report", "--tag", "revised")
  expect(first.revision).toBe(1)

  const second = await publishJson("final.html", "--artifact", first.url)
  expect(second).toEqual({ ...first, revision: 2 })
  expect(await (await fetch(first.contentUrl)).text()).toContain("two")

  const third = await publishJson("draft.html", "--artifact", first.id, "--title", "Q3 results", "--tag", "done")
  expect(third).toEqual({ ...first, revision: 3, title: "Q3 results" })
  const listed = JSON.parse((await start(["list", "--tag", "revised", "--json"])).out) as { artifacts: unknown }
  expect(listed.artifacts).toMatchObject([{ id: first.id, title: "Q3 results", tags: ["done", "revised"] }])

  const plain = await start(["publish", "final.html", "--artifact", first.contentUrl])
  expect(plain.out.split("\n")).toEqual([first.url, first.contentUrl])
})

it.concurrent("never creates an artifact when the one to revise does not exist", async () => {
  const { start, login } = computer("missing")
  expect((await login("--name", "misser")).code).toBe(0)
  await writeFile(join(folder, "stray.html"), "<title>Stray</title>")
  const missing = await start(["publish", "stray.html", "--artifact", "0".repeat(24)])
  expect([missing.code, missing.err]).toEqual([1, expect.stringContaining("was not found")])
  const typo = await start(["publish", "stray.html", "--artifact", "https://x.dev/a/short"])
  expect([typo.code, typo.err]).toEqual([1, expect.stringContaining("not an artifact id or link")])
  expect((await start(["list", "--search", "Stray"])).out).toBe("No artifacts found")
})

it.concurrent("prints a token for CI without saving it", async () => {
  const { start, login } = computer("ci")
  const { code, out } = await login("--print-token", "--name", "ci")
  expect(code).toBe(0)
  await writeFile(join(folder, "shot.png"), "not really a png")
  const published = await start(["publish", "shot.png"], { ARTIFLOW_URL: worker.origin, ARTIFLOW_TOKEN: out })
  expect(published.out.split("\n")).toEqual([
    expect.stringMatching(new RegExp(`^${worker.origin}/a/[0-9A-Za-z]{24}$`)),
    expect.stringMatching(new RegExp(`^${worker.origin}/c/[0-9A-Za-z]{24}/$`)),
  ])
  expect((await start(["auth", "status"])).code).toBe(1)
})

it.concurrent("never sends a saved token to a different server", async () => {
  const { start, login } = computer("two-servers")
  expect((await login()).code).toBe(0)
  expect((await start(["list"])).code).toBe(0)
  const other = await start(["list"], { ARTIFLOW_URL: "http://localhost:9" })
  expect([other.code, other.err]).toEqual([1, expect.stringContaining("not connected")])

  // The other way around: a token from the environment is not sent to the saved server.
  const noAddress = await start(["list"], { ARTIFLOW_TOKEN: "for-another-server" })
  expect([noAddress.code, noAddress.err]).toEqual([1, expect.stringContaining("set ARTIFLOW_URL")])

  // Logging out must not touch either connection while the environment decides which one is used.
  const environment = { ARTIFLOW_URL: "http://localhost:9", ARTIFLOW_TOKEN: "for-another-server" }
  expect(await start(["auth", "logout"], environment)).toMatchObject({ code: 1 })
  // Logging in would save a token that is never used.
  const useless = await start(["auth", "login", worker.origin, "--no-browser"], environment)
  expect([useless.code, useless.err]).toEqual([1, expect.stringContaining("ARTIFLOW_TOKEN is set")])
  expect((await start(["list"])).code).toBe(0)
})

it.concurrent("explains wrong input in one line instead of a stack trace", async () => {
  const { start } = computer("mistakes")
  const environment = { ARTIFLOW_URL: worker.origin, ARTIFLOW_TOKEN: "unused" }
  for (const args of [
    ["list", "--search", "x".repeat(101)],
    ["list", "--repo", ""],
    ["auth", "login", worker.origin, "--name", "x".repeat(120)],
  ]) {
    const { code, out, err } = await start(args, environment)
    expect(code).toBe(1)
    expect(out + err).not.toMatch(/\n\s+at |Could not reach/)
  }
})

it.concurrent("opens only the server's own approval page, whatever the server answers", async () => {
  const { start } = computer("wrong-server")
  const server = createServer((request, response) => {
    request.resume()
    response.setHeader("content-type", "application/json")
    response.end(
      JSON.stringify(
        request.url === "/api/auth/device/code"
          ? {
              device_code: "d",
              user_code: "ABCD2345",
              verification_uri: "https://evil.example",
              verification_uri_complete: "https://evil.example/?x",
              expires_in: 600,
              interval: 0,
            }
          : { error: "access_denied" },
      ),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  const { err } = await start(["auth", "login", `http://127.0.0.1:${port}`, "--no-browser"])
  server.close()
  expect(err).toContain(`http://127.0.0.1:${port}/connect?user_code=ABCD2345`)
  expect(err).not.toContain("evil.example")
})
