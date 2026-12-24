import { type ArtifactId, COMPATIBILITY_HEADER, COMPATIBILITY_NUMBER, RPC_PATH } from "@artiflow/contract"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { connectCli, describeFiles, publish, rpc, signIn, upload, type Credentials } from "./api.ts"
import { startWorker } from "./startWorker.ts"

let origin: string
let stop: () => Promise<void>
let browser: Credentials
let cli: Credentials
beforeAll(async () => {
  const worker = await startWorker()
  origin = worker.origin
  stop = worker.stop
  browser = (await signIn(origin)).browser
  cli = (await connectCli(origin, browser)).cli
})
afterAll(() => stop?.())

const OWN = String(COMPATIBILITY_NUMBER)
const file = { path: "a.txt", contentType: "text/plain", body: "a" }
const call = (tag: string, payload: unknown, headers: Credentials) =>
  fetch(`${origin}${RPC_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify([{ _tag: "Request", id: "1", tag, payload, headers: [] }]),
  })
const without = ({ [COMPATIBILITY_HEADER]: _, ...headers }: Credentials) => headers

describe("a CLI that does not fit this server", () => {
  it.each(["0", String(COMPATIBILITY_NUMBER + 1), "", "1.0", "one"])(
    "is refused with the number %j before anything happens",
    async (number) => {
      const { id } = await publish(origin, browser, [file])
      const headers = { ...cli, [COMPATIBILITY_HEADER]: number }
      const response = await call("DeleteArtifact", { id }, headers)
      expect([response.status, response.headers.get(COMPATIBILITY_HEADER)]).toEqual([409, OWN])
      expect(await response.text()).toContain(OWN)
      expect((await fetch(`${origin}/c/${id}/`)).status).toBe(200)
    },
  )

  it("is refused when its token comes without a number, because it is too old to send one", async () => {
    const { id } = await publish(origin, browser, [file])
    expect((await call("DeleteArtifact", { id }, without(cli))).status).toBe(409)
    expect((await fetch(`${origin}/c/${id}/`)).status).toBe(200)
  })

  it("cannot upload a file or start a login", async () => {
    const target = await rpc(origin, cli, (client) =>
      client.BeginPublish({ title: "T", entry: null, files: describeFiles([file]), source: {}, tags: [] }),
    )
    const wrong = { [COMPATIBILITY_HEADER]: String(COMPATIBILITY_NUMBER + 1) }
    expect((await upload(origin, { ...cli, ...wrong }, target, file)).status).toBe(409)
    await expect(rpc(origin, cli, (client) => client.CompletePublish(target))).rejects.toMatchObject({
      _tag: "UploadIncomplete",
    })
    const login = await fetch(`${origin}/api/auth/device/code`, {
      method: "POST",
      headers: { "content-type": "application/json", ...wrong },
      body: JSON.stringify({ client_id: "artiflow-cli:laptop" }),
    })
    expect([login.status, login.headers.get(COMPATIBILITY_HEADER)]).toEqual([409, OWN])
    // The same upload works with the right number, so the number is what stopped it.
    expect((await upload(origin, cli, target, file)).status).toBe(204)
    await rpc(origin, cli, (client) => client.CompletePublish(target))
  })
})

it("states its number on every answer from the API, including refusals", async () => {
  const missing = { id: "a".repeat(24) as ArtifactId, revision: 1 as never }
  const answers = await Promise.all([
    call("GetSession", null, {}),
    call("NoSuchCall", null, {}),
    upload(origin, {}, missing, file),
    upload(origin, cli, missing, file),
    fetch(`${origin}/api/auth/device/code`, { method: "POST" }),
    fetch(`${origin}/api/nothing`),
  ])
  expect(answers.map((answer) => answer.headers.get(COMPATIBILITY_HEADER))).toEqual(answers.map(() => OWN))
})

it("lets the interface work without a number, because this server delivered it", async () => {
  const { response, browser: signedIn } = await signIn(origin)
  expect(response.status).toBe(200)
  // The answer is copied to add the number, which must not lose the cookie.
  expect(response.headers.getSetCookie().join()).toContain("HttpOnly")
  expect(await rpc(origin, signedIn, (client) => client.GetSession())).toEqual({ signedIn: true })
})
