import { execFile } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { unstable_startWorker } from "wrangler"

const run = promisify(execFile)
export const webRoot = new URL("..", import.meta.url).pathname

export const OWNER_SECRET = "correct horse battery staple"

/** Creates an empty local database and file store in a folder of its own. */
export const createState = async () => {
  const state = await mkdtemp(join(tmpdir(), "artiflow-test-"))
  await run("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], {
    cwd: webRoot,
    env: { ...process.env, CI: "1" },
  })
  return state
}

/** Runs the real Worker on a free port, with an empty local database and file store of its own. */
export const startWorker = async (
  vars: Record<string, string> = {},
  options: { readonly withInterface?: boolean } = {},
) => {
  const state = await createState()
  const assets = options.withInterface === true ? join(webRoot, ".wrangler/test-interface") : join(state, "assets")
  if (options.withInterface !== true) {
    await mkdir(assets)
    await writeFile(join(assets, "index.html"), "<title>Artiflow</title>")
  }
  const worker = await unstable_startWorker({
    config: join(webRoot, "wrangler.jsonc"),
    entrypoint: join(webRoot, "src/worker/index.ts"),
    bindings: Object.fromEntries(
      Object.entries({ ARTIFLOW_OWNER_SECRET: OWNER_SECRET, ...vars }).map(([name, value]) => [
        name,
        { type: "plain_text" as const, value },
      ]),
    ),
    assets,
    dev: {
      persist: state,
      server: { port: 0 },
      inspector: false,
      logLevel: (process.env.WORKER_LOG as "error" | undefined) ?? "error",
      watch: false,
    },
  })
  await worker.ready
  const url = await worker.url
  return {
    origin: url.origin,
    /** Runs the scheduled clean-up now. */
    runSchedule: async () => {
      const response = await fetch(new URL("/cdn-cgi/handler/scheduled", url))
      if (!response.ok) throw new Error(`The scheduled run failed: ${response.status} ${await response.text()}`)
    },
    /** Whether the file store holds an object, seen from outside the Worker. */
    hasStoredFile: (key: string) =>
      run(
        "npx",
        ["wrangler", "r2", "object", "get", `artiflow-files/${key}`, "--local", "--persist-to", state, "--pipe"],
        { cwd: webRoot, env: { ...process.env, CI: "1" } },
      ).then(
        () => true,
        (error: unknown) => {
          if (String(error).includes("does not exist")) return false
          throw error
        },
      ),
    /**
     * Runs a statement on this Worker's own database, from a process of its own. A request that writes at the same moment
     * fails, because the database is locked.
     */
    sql: async (command: string): Promise<unknown> => {
      const { stdout } = await run(
        "npx",
        ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", state, "--json", "--command", command],
        { cwd: webRoot, env: { ...process.env, CI: "1" } },
      )
      return JSON.parse(stdout)
    },
    stop: async () => {
      await worker.dispose()
      await rm(state, { recursive: true, force: true })
    },
  }
}
