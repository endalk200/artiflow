import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { publish, signIn, type Credentials } from "./api.ts"
import { startWorker } from "./startWorker.ts"

let origin: string
let stop: () => Promise<void>
let owner: Credentials
beforeAll(async () => {
  const worker = await startWorker()
  origin = worker.origin
  stop = worker.stop
  owner = (await signIn(origin)).browser
})
afterAll(() => stop?.())

const html = (path: string, body = "<p>Hi</p>") => ({ path, contentType: "text/html; charset=utf-8", body })
const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  fetch(`${origin}${path}`, { headers, method, redirect: "manual" })

describe("content", () => {
  it("is sandboxed, embeddable, hidden from search engines and checked on every use", async () => {
    const { id } = await publish(origin, owner, [html("index.html")])
    const response = await get(`/c/${id}/`)
    const policy = response.headers.get("content-security-policy") ?? ""
    expect(policy).toMatch(/^sandbox .*allow-scripts/)
    expect(policy).not.toContain("allow-same-origin")
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8")
    expect(response.headers.get("access-control-allow-origin")).toBe("*")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.get("x-robots-tag")).toBe("noindex")
    expect(response.headers.get("cache-control")).toBe("no-cache")
  })

  it("serves a folder so that relative addresses work", async () => {
    const { id } = await publish(origin, owner, [html("site/index.html"), html("site/a b.html", "second")])
    const entry = await get(`/c/${id}/`)
    expect(entry.status).toBe(302)
    expect(entry.headers.get("location")).toBe(`/c/${id}/site/index.html`)
    expect(await (await get(`/c/${id}/site/a%20b.html`)).text()).toBe("second")
    expect(await (await get(`/c/${id}/site/`)).text()).toBe("<p>Hi</p>")
    expect((await get(`/c/${id}@1/site/index.html`)).status).toBe(200)
  })

  it("adds the slash that relative addresses need", async () => {
    const { id } = await publish(origin, owner, [html("index.html")])
    expect((await get(`/c/${id}`)).headers.get("location")).toBe(`/c/${id}/index.html`)
  })

  it("keeps the query of the address when it redirects", async () => {
    const { id } = await publish(origin, owner, [html("site/index.html")])
    expect((await get(`/c/${id}/?month=3`)).headers.get("location")).toBe(`/c/${id}/site/index.html?month=3`)
  })

  it("has no content link of its own when there is no entry", async () => {
    const { id } = await publish(origin, owner, [html("a.html"), html("b.html")], { entry: null })
    expect((await get(`/c/${id}/`)).status).toBe(404)
    expect((await get(`/c/${id}/a.html`)).status).toBe(200)
  })

  it("answers byte ranges, so that people can seek in videos", async () => {
    const { id } = await publish(origin, owner, [{ path: "v.mp4", contentType: "video/mp4", body: "0123456789" }])
    const part = async (range: string) => {
      const response = await get(`/c/${id}/v.mp4`, { range })
      return [response.status, response.headers.get("content-range"), await response.text()]
    }
    expect(await part("bytes=2-4")).toEqual([206, "bytes 2-4/10", "234"])
    expect(await part("bytes=7-")).toEqual([206, "bytes 7-9/10", "789"])
    expect(await part("bytes=-3")).toEqual([206, "bytes 7-9/10", "789"])
    expect(await part("bytes=5-999")).toEqual([206, "bytes 5-9/10", "56789"])
    expect(await part("bytes=10-")).toEqual([416, "bytes */10", ""])
    expect(await part("bytes=4-2")).toEqual([200, null, "0123456789"])
  })

  it("answers HEAD and unchanged content without a body", async () => {
    const { id } = await publish(origin, owner, [html("index.html")])
    const head = await get(`/c/${id}/`, {}, "HEAD")
    expect([head.status, head.headers.get("content-length")]).toEqual([200, "9"])
    const etag = head.headers.get("etag") ?? ""
    // Cloudflare marks the validator as weak when it compresses a response.
    for (const match of [etag, `W/${etag}`, `"other", W/${etag}`, "*"]) {
      expect((await get(`/c/${id}/`, { "if-none-match": match })).status).toBe(304)
    }
    expect((await get(`/c/${id}/`, { "if-none-match": '"other"' })).status).toBe(200)
    const ranged = await get(`/c/${id}/`, { range: "bytes=0-1" }, "HEAD")
    expect([ranged.status, ranged.headers.get("content-length")]).toEqual([200, "9"])
  })

  it.each(["/c/", "/c/short/", "/c/..%2f..%2fetc/", `/c/${"0".repeat(24)}/`, `/c/${"0".repeat(24)}@x/`, "/c/%ff/"])(
    "answers 404 for %s",
    async (path) => {
      expect((await get(path)).status).toBe(404)
    },
  )

  it("serves empty files", async () => {
    const { id } = await publish(origin, owner, [html("index.html", "")])
    const response = await get(`/c/${id}/`)
    expect([response.status, await response.text()]).toEqual([200, ""])
  })
})
