import { Buffer } from "node:buffer"
import { request } from "node:http"
import {
  ArtiflowRpcs,
  COMPATIBILITY_HEADER,
  COMPATIBILITY_NUMBER,
  RPC_PATH,
  uploadPath,
  type ArtifactId,
  type FilePath,
  type RevisionNumber,
} from "@artiflow/contract"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { OWNER_SECRET } from "./startWorker.ts"

export type Credentials = Record<string, string>

const makeClient = RpcClient.make(ArtiflowRpcs)
type Client = Effect.Success<typeof makeClient>

export const rpc = <A, E>(origin: string, headers: Credentials, use: (client: Client) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* use(yield* makeClient)
    }).pipe(
      Effect.provide(
        RpcClient.layerProtocolHttp({
          url: `${origin}${RPC_PATH}`,
          transformClient: HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
        }).pipe(Layer.provide([FetchHttpClient.layer, RpcSerialization.layerJson])),
      ),
      Effect.scoped,
    ),
  )

export const signIn = async (origin: string, secret = OWNER_SECRET) => {
  const response = await fetch(`${origin}/api/auth/owner/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ secret }),
  })
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")
  return { response, browser: { cookie, origin } satisfies Credentials }
}

const post = (url: string, headers: Credentials, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })

export const requestDeviceCode = async (origin: string, name = "laptop") => {
  const response = await post(`${origin}/api/auth/device/code`, {}, { client_id: `artiflow-cli:${name}` })
  return (await response.json()) as { device_code: string; user_code: string; verification_uri_complete: string }
}

export const approveDevice = async (origin: string, approver: Credentials, userCode: string) => {
  // Opening the approval page ties the code to the signed-in owner, and approving requires that.
  const opened = await fetch(`${origin}/api/auth/device?user_code=${userCode}`, { headers: approver })
  if (!opened.ok) throw new Error(`Opening the code failed: ${opened.status}`)
  return post(`${origin}/api/auth/device/approve`, { origin, ...approver }, { userCode })
}

export const redeemDevice = (origin: string, deviceCode: string, name = "laptop") =>
  post(
    `${origin}/api/auth/device/token`,
    {},
    {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: deviceCode,
      client_id: `artiflow-cli:${name}`,
    },
  )

/** What a CLI sends with every request. */
export const withToken = (token: string): Credentials => ({
  authorization: `Bearer ${token}`,
  [COMPATIBILITY_HEADER]: String(COMPATIBILITY_NUMBER),
})

export const connectCli = async (origin: string, browser: Credentials, name = "laptop") => {
  const code = await requestDeviceCode(origin, name)
  const approval = await approveDevice(origin, browser, code.user_code)
  if (!approval.ok) throw new Error(`Approval failed: ${approval.status} ${await approval.text()}`)
  const response = await redeemDevice(origin, code.device_code, name)
  const { access_token } = (await response.json()) as { access_token: string }
  return { response, cli: withToken(access_token) }
}

export interface TestFile {
  readonly path: string
  readonly contentType: string
  readonly body: string
}

export const upload = (
  origin: string,
  headers: Credentials,
  target: { readonly id: ArtifactId; readonly revision: RevisionNumber },
  file: TestFile,
) =>
  fetch(`${origin}${uploadPath(target.id, target.revision, file.path as FilePath)}`, {
    method: "PUT",
    headers,
    body: file.body,
  })

/** Starts an upload that sends half of the body, and finishes only when told to. */
export const slowUpload = async (
  origin: string,
  headers: Credentials,
  target: { readonly id: ArtifactId; readonly revision: RevisionNumber },
  file: TestFile,
) => {
  const body = Buffer.from(file.body)
  const outgoing = request(`${origin}${uploadPath(target.id, target.revision, file.path as FilePath)}`, {
    method: "PUT",
    headers: { ...headers, "content-length": body.length },
  })
  const status = new Promise<number | undefined>((resolve, reject) => {
    outgoing.on("response", (response) => {
      response.resume()
      resolve(response.statusCode)
    })
    outgoing.on("error", reject)
  })
  outgoing.write(body.subarray(0, body.length / 2))
  // Long enough for the Worker to have checked the upload and started to store it.
  await new Promise((resolve) => setTimeout(resolve, 500))
  return {
    finish: () => {
      outgoing.end(body.subarray(body.length / 2))
      return status
    },
  }
}

export const describeFiles = (files: ReadonlyArray<TestFile>) =>
  files.map((file) => ({
    path: file.path as FilePath,
    contentType: file.contentType,
    size: Buffer.byteLength(file.body),
  }))

export const publish = async (
  origin: string,
  headers: Credentials,
  files: ReadonlyArray<TestFile>,
  details: {
    title?: string
    entry?: string | null
    tags?: ReadonlyArray<string>
    source?: { repository?: string; branch?: string }
  } = {},
) => {
  const target = await rpc(origin, headers, (client) =>
    client.BeginPublish({
      title: details.title ?? "Untitled",
      entry: (details.entry === undefined ? (files[0]?.path ?? null) : details.entry) as FilePath | null,
      files: describeFiles(files),
      source: details.source ?? {},
      tags: details.tags ?? [],
    }),
  )
  return finish(origin, headers, target, files)
}

/** Uploads the files of a revision or an artifact that has begun, and completes it. */
export const finish = async (
  origin: string,
  headers: Credentials,
  target: { readonly id: ArtifactId; readonly revision: RevisionNumber },
  files: ReadonlyArray<TestFile>,
) => {
  for (const file of files) {
    const response = await upload(origin, headers, target, file)
    if (!response.ok) throw new Error(`Uploading ${file.path} failed: ${response.status}`)
  }
  return rpc(origin, headers, (client) => client.CompletePublish(target))
}

export const beginRevision = (
  origin: string,
  headers: Credentials,
  id: ArtifactId,
  files: ReadonlyArray<TestFile>,
  details: { title?: string; tags?: ReadonlyArray<string> } = {},
) =>
  rpc(origin, headers, (client) =>
    client.BeginRevision({
      id,
      entry: (files[0]?.path ?? null) as FilePath | null,
      files: describeFiles(files),
      tags: details.tags ?? [],
      ...(details.title === undefined ? {} : { title: details.title }),
    }),
  )

export const revise = async (
  origin: string,
  headers: Credentials,
  id: ArtifactId,
  files: ReadonlyArray<TestFile>,
  details: { title?: string; tags?: ReadonlyArray<string> } = {},
) => finish(origin, headers, await beginRevision(origin, headers, id, files, details), files)
