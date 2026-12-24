import { CLI_CLIENT_PREFIX } from "@artiflow/contract"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { answerDeviceAtom, deviceRequestAtom } from "../api.ts"
import { Button, ErrorText, inputClass, Notice } from "../components.tsx"

const displayCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code)

function EnterCode() {
  const navigate = useNavigate({ from: "/connect" })
  const [code, setCode] = useState("")
  return (
    <form
      className="mx-auto max-w-sm space-y-3 py-16"
      onSubmit={(event) => {
        event.preventDefault()
        void navigate({ search: { user_code: code.replace(/[^a-z0-9]/gi, "").toUpperCase() } })
      }}
    >
      <h1 className="text-2xl font-semibold">Connect a CLI</h1>
      <label className="block text-sm text-muted" htmlFor="code">
        Enter the code that the CLI shows
      </label>
      <input
        id="code"
        required
        autoComplete="off"
        placeholder="ABCD-EFGH"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        className={`${inputClass} font-mono uppercase`}
      />
      <Button type="submit" kind="primary" className="w-full">
        Continue
      </Button>
    </form>
  )
}

function Approval({ userCode }: { readonly userCode: string }) {
  const request = useAtomValue(deviceRequestAtom(userCode))
  const [answer, respond] = useAtom(answerDeviceAtom)
  if (AsyncResult.isSuccess(answer)) {
    return answer.value === "approved" ? (
      <Notice title="The CLI is connected">You can close this page and go back to your terminal.</Notice>
    ) : (
      <Notice title="Request denied">The CLI did not get a token.</Notice>
    )
  }
  return AsyncResult.builder(request)
    .onInitial(() => <p className="py-12 text-center text-muted">Loading…</p>)
    .onSuccess(({ status, client_id }) => {
      if (status !== "pending")
        return <Notice title="This code was already used">Run artiflow auth login again.</Notice>
      return (
        <section className="mx-auto max-w-md py-12">
          <h1 className="text-2xl font-semibold">Connect this CLI?</h1>
          <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-surface text-sm">
            <div className="flex justify-between gap-4 px-4 py-3">
              <dt className="text-muted">Name</dt>
              <dd className="font-medium break-all">{client_id?.replace(CLI_CLIENT_PREFIX, "") ?? "Unknown"}</dd>
            </div>
            <div className="flex justify-between gap-4 px-4 py-3">
              <dt className="text-muted">Code</dt>
              <dd className="font-mono font-medium">{displayCode(userCode)}</dd>
            </div>
          </dl>
          <p className="mt-4 text-sm text-muted">
            Approve only if you just ran artiflow auth login and it shows the same code. This CLI will be able to
            publish, list and delete your artifacts.
          </p>
          {AsyncResult.builder(answer)
            .onErrorTag("AuthRefusal", (error) => <ErrorText>{error.message}</ErrorText>)
            .orNull()}
          <div className="mt-5 flex gap-2">
            <Button kind="primary" disabled={answer.waiting} onClick={() => respond({ userCode, approve: true })}>
              Approve
            </Button>
            <Button disabled={answer.waiting} onClick={() => respond({ userCode, approve: false })}>
              Deny
            </Button>
          </div>
        </section>
      )
    })
    .onErrorTag("AuthRefusal", (error) => <Notice title="This CLI cannot be connected">{error.message}</Notice>)
    .orElse(() => <Notice title="Something went wrong">Reload the page to try again.</Notice>)
}

export function ConnectPage() {
  const { user_code } = useSearch({ from: "/connect" })
  return user_code === undefined ? <EnterCode /> : <Approval key={user_code} userCode={user_code} />
}
