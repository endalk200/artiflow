import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { Effect, Option } from "effect"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { chooseEntry, chooseTitle, collectFiles, contentTypeOf, titleFromHtml } from "../src/files.ts"
import { repositoryFromRemote } from "../src/source.ts"
import { parseServer } from "../src/Connection.ts"
import { parseArtifactReference } from "../src/commands.ts"

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "artiflow-files-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const write = async (files: Record<string, string>) => {
  for (const [path, body] of Object.entries(files)) {
    await mkdir(join(folder, path, ".."), { recursive: true })
    await writeFile(join(folder, path), body)
  }
}
const run = <A, E>(effect: Effect.Effect<A, E, NodeServices.NodeServices>) =>
  Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)))

describe("collecting files", () => {
  it("leaves out hidden files, dependencies and links", async () => {
    await write({
      "index.html": "",
      "assets/app.js": "",
      ".env": "SECRET=1",
      ".git/config": "",
      "node_modules/x/index.js": "",
      "assets/.DS_Store": "",
    })
    await symlink("/etc/hosts", join(folder, "hosts"))
    const collected = await run(collectFiles(folder))
    expect(collected.files.map((file) => file.path).toSorted()).toEqual(["assets/app.js", "index.html"])
    expect([...collected.skipped].toSorted()).toEqual([".env", ".git", "assets/.DS_Store", "hosts", "node_modules"])
  })

  it("explains a missing path and an empty folder", async () => {
    await expect(run(collectFiles(join(folder, "nope")))).rejects.toThrow(/no file or folder/)
    await expect(run(collectFiles(folder))).rejects.toThrow(/no files to publish/)
  })
})

describe("the entry", () => {
  const entryOf = async (chosen?: string) =>
    (await run(Effect.flatMap(collectFiles(folder), (files) => chooseEntry(files, Option.fromNullishOr(chosen)))))?.path

  it("is index.html, or the chosen file, or nothing", async () => {
    await write({ "a.html": "", "b.html": "" })
    expect(await entryOf()).toBeUndefined()
    expect(await entryOf("./b.html")).toBe("b.html")
    await expect(entryOf("c.html")).rejects.toThrow(/no c.html/)
    await write({ "index.html": "" })
    expect(await entryOf()).toBe("index.html")
  })
})

describe("the title", () => {
  const titleOf = async (path: string, given?: string) =>
    run(
      Effect.gen(function* () {
        const files = yield* collectFiles(join(folder, path))
        return yield* chooseTitle(files, yield* chooseEntry(files, Option.none()), Option.fromNullishOr(given))
      }),
    )

  it("prefers the given title, then the page's title, then the file name", async () => {
    await write({ "a.html": "<title>Q3 &amp; Q4</title>", "b.html": "<h1>No title</h1>", "c.png": "" })
    expect(await titleOf("a.html", "Mine")).toBe("Mine")
    expect(await titleOf("a.html")).toBe("Q3 & Q4")
    expect(await titleOf("b.html")).toBe("b.html")
    expect(await titleOf("c.png")).toBe("c.png")
  })

  it("ignores an empty page title", () => {
    expect(titleFromHtml("<title> \n </title>")).toBeUndefined()
  })
})

it("knows common content types", () => {
  expect(contentTypeOf("a/B.HTML")).toBe("text/html; charset=utf-8")
  expect(contentTypeOf("clip.mp4")).toBe("video/mp4")
  expect(contentTypeOf("archive.tar.zst")).toBe("application/octet-stream")
  // Names that every JavaScript object has must not count as known types.
  expect(contentTypeOf("data.constructor")).toBe("application/octet-stream")
  expect(contentTypeOf("Makefile")).toBe("application/octet-stream")
})

it.each([
  ["git@github.com:me/repo.git", "me/repo"],
  ["https://github.com/me/repo", "me/repo"],
  ["https://user:token@gitlab.com/group/sub/repo.git", "group/sub/repo"],
  ["ssh://git@host:22/me/repo.git", "me/repo"],
  ["", undefined],
])("reads the repository from %j", (remote, repository) => {
  expect(repositoryFromRemote(remote)).toBe(repository)
})

it("accepts https addresses, and http only on this computer", async () => {
  expect(await run(parseServer("my.example.com/some/page"))).toBe("https://my.example.com")
  expect(await run(parseServer("http://localhost:5173/"))).toBe("http://localhost:5173")
  await expect(run(parseServer("http://my.example.com"))).rejects.toThrow(/https/)
  await expect(run(parseServer("http://"))).rejects.toThrow(/not a valid address/)
})

it("finds the artifact id in links", async () => {
  const id = "a".repeat(24)
  for (const input of [id, `https://x.dev/a/${id}`, `https://x.dev/c/${id}/`, `https://x.dev/c/${id}@1/a.png`]) {
    expect(await run(parseArtifactReference(input))).toBe(id)
  }
  await expect(run(parseArtifactReference("https://x.dev/a/short"))).rejects.toThrow(/not an artifact/)
})
