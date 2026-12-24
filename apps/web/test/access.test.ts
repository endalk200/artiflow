import { request } from "node:http"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  approveDevice,
  connectCli,
  publish,
  redeemDevice,
  requestDeviceCode,
  rpc,
  signIn,
  type Credentials,
} from "./api.ts"
import { startWorker } from "./startWorker.ts"

let origin: string
let stop: () => Promise<void>
let browser: Credentials
beforeAll(async () => {
  const worker = await startWorker()
  origin = worker.origin
  stop = worker.stop
  browser = (await signIn(origin)).browser
})
afterAll(() => stop?.())

const isSignedIn = async (headers: Credentials) =>
  (await rpc(origin, headers, (client) => client.GetSession())).signedIn

const list = (headers: Credentials) =>
  rpc(origin, headers, (client) => client.ListArtifacts({ filter: {}, cursor: null }))

describe("the owner secret", () => {
  it("signs the owner in with a cookie that scripts cannot read", async () => {
    const { response, browser: session } = await signIn(origin)
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie().join()).toMatch(/HttpOnly/i)
    expect(response.headers.getSetCookie().join()).toMatch(/SameSite=Lax/i)
    expect(await isSignedIn(session)).toBe(true)
  })

  it("rejects any other secret", async () => {
    const { response, browser: session } = await signIn(origin, "wrong wrong wrong wrong")
    expect(response.status).toBe(401)
    expect(await isSignedIn(session)).toBe(false)
  })
})

describe("a browser session", () => {
  it.each([
    ["a sandboxed artifact", "null"],
    ["another site", "https://example.com"],
  ])("is ignored when the request comes from %s", async (_, foreignOrigin) => {
    const headers = { ...browser, origin: foreignOrigin }
    expect(await isSignedIn(headers)).toBe(false)
    await expect(list(headers)).rejects.toMatchObject({ _tag: "Unauthorized" })
  })

  it("is ignored when the request does not say where it comes from", async () => {
    expect(await isSignedIn({ cookie: browser["cookie"] ?? "" })).toBe(false)
  })
})

describe("device login", () => {
  it("gives a CLI a token once the owner approves it, and never a cookie", async () => {
    const code = await requestDeviceCode(origin)
    expect(code.verification_uri_complete).toBe(`${origin}/connect?user_code=${code.user_code}`)
    const early = await redeemDevice(origin, code.device_code)
    expect(await early.json()).toMatchObject({ error: "authorization_pending" })

    const { response, cli } = await connectCli(origin, browser)
    expect(response.headers.getSetCookie()).toEqual([])
    expect((await list(cli)).artifacts).toEqual([])
  })

  it("cannot be approved by a visitor", async () => {
    const code = await requestDeviceCode(origin)
    expect((await approveDevice(origin, {}, code.user_code)).status).toBe(401)
  })

  it("cannot be approved with a CLI token, so an agent cannot connect more CLIs", async () => {
    const { cli } = await connectCli(origin, browser)
    const token = (cli.authorization ?? "").slice("Bearer ".length)
    const code = await requestDeviceCode(origin)
    expect((await approveDevice(origin, cli, code.user_code)).status).toBe(401)
    const asCookie = { cookie: `artiflow.session_token=${token}` }
    expect((await approveDevice(origin, asCookie, code.user_code)).status).toBe(401)
  })
})

describe("CLI tokens", () => {
  it("are listed by name and stop working when the owner cancels them", async () => {
    const first = await connectCli(origin, browser, "to-cancel")
    const second = await connectCli(origin, browser, "to-keep")
    const tokens = await rpc(origin, browser, (client) => client.ListCliTokens())
    const cancelled = tokens.find((token) => token.name === "to-cancel")
    expect(tokens.map((token) => token.name)).toContain("to-keep")
    const lifetime = (cancelled?.expiresAt ?? 0) - Date.now()
    expect(lifetime / 86_400_000).toBeCloseTo(365, 0)

    await rpc(origin, browser, (client) => client.CancelCliToken({ id: cancelled?.id ?? "" }))
    await expect(list(first.cli)).rejects.toMatchObject({ _tag: "Unauthorized" })
    await expect(list(second.cli)).resolves.toBeDefined()
  })

  it("cannot list or cancel CLI tokens", async () => {
    const { cli } = await connectCli(origin, browser)
    await expect(rpc(origin, cli, (client) => client.ListCliTokens())).rejects.toMatchObject({ _tag: "Unauthorized" })
    await expect(rpc(origin, cli, (client) => client.CancelCliToken({ id: "x" }))).rejects.toMatchObject({
      _tag: "Unauthorized",
    })
  })
})

describe("an address without encryption", () => {
  const visit = (path: string, host: string) =>
    new Promise<{ status: number | undefined; location: string | undefined }>((resolve, reject) => {
      request(`${origin}${path}`, { headers: { host } }, (response) => {
        response.resume()
        resolve({ status: response.statusCode, location: response.headers.location })
      })
        .on("error", reject)
        .end()
    })

  it.each(["/", "/connect?user_code=AB", "/api/auth/get-session", "/c/x/"])("is redirected: %s", async (path) => {
    const { status, location } = await visit(path, "artiflow.example.com")
    // The local server rewrites the scheme of the address on its way out, so only the live site shows https here.
    expect([status, location?.replace(/^https?:/, "")]).toEqual([308, `//artiflow.example.com${path}`])
  })

  it("still works on this computer, where development happens", async () => {
    expect((await visit("/", "localhost")).status).toBe(200)
  })
})

describe("a visitor", () => {
  it("cannot publish, list or delete", async () => {
    const artifact = await publish(origin, browser, [{ path: "a.txt", contentType: "text/plain", body: "a" }])
    await expect(list({})).rejects.toMatchObject({ _tag: "Unauthorized" })
    await expect(rpc(origin, {}, (client) => client.DeleteArtifact({ id: artifact.id }))).rejects.toMatchObject({
      _tag: "Unauthorized",
    })
    await expect(publish(origin, {}, [])).rejects.toMatchObject({ _tag: "Unauthorized" })
    await expect(list({ authorization: "Bearer made-up" })).rejects.toMatchObject({ _tag: "Unauthorized" })
  })
})

// Last, because it uses up the attempts of this Worker.
describe("guessing the owner secret", () => {
  it("is blocked after a few attempts, even for the right secret", async () => {
    for (let attempt = 0; attempt < 5; attempt++) await signIn(origin, `guess number ${attempt}`)
    expect((await signIn(origin)).response.status).toBe(429)
  })
})
