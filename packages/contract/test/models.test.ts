import { describe, expect, it } from "vitest"
import { Schema } from "effect"
import { ArtifactId, contentFilePath, FilePath, repositoryFromRemote, Tag } from "../src/index.ts"

const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown) => Schema.is(schema)(value)

describe("FilePath", () => {
  it.each(["index.html", "assets/app.js", "with space/ü.png", "..hidden", "a/...b"])("accepts %s", (path) => {
    expect(accepts(FilePath, path)).toBe(true)
  })
  it.each([
    "",
    "/etc/passwd",
    "../up",
    "a/../b",
    "a//b",
    "./a",
    "a/",
    "a\\b",
    "a\u0000b",
    "x".repeat(901),
    "ü".repeat(451),
  ])("rejects %j", (path) => {
    expect(accepts(FilePath, path)).toBe(false)
  })
})

describe("Tag", () => {
  it("accepts simple lowercase words and rejects the rest", () => {
    expect(accepts(Tag, "design-review.v2")).toBe(true)
    expect(accepts(Tag, "Design")).toBe(false)
    expect(accepts(Tag, "two words")).toBe(false)
  })
})

describe("contentFilePath", () => {
  it("encodes each path segment but keeps the slashes", () => {
    const id = ArtifactId.make("a".repeat(24))
    expect(contentFilePath(id, FilePath.make("a dir/50%?#.png"))).toBe(`/c/${id}/a%20dir/50%25%3F%23.png`)
  })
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
