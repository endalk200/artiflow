import { CLI_CLIENT_PREFIX } from "@artiflow/contract"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { answerDeviceAtom, deviceRequestAtom } from "../api.ts"
import { Button, Commands, ErrorText, inputClass, LoadingRows, Notice, PageHeader } from "../components.tsx"

const displayCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code)

function EnterCode() {
  const navigate = useNavigate({ from: "/connect" })
  const [code, setCode] = useState("")
  return (
    <form
      className="max-w-md"
      onSubmit={(event) => {
        event.preventDefault()
        void navigate({ search: { user_code: code.replace(/[^a-z0-9]/gi, "").toUpperCase() } })
      }}
    >
      <PageHeader title="Connect a CLI" description="Run this in a terminal to get a code:" />
      <div className="-mt-3 mb-7">
        <Commands lines={[`artiflow auth login ${location.origin}`]} />
      </div>
      <label className="block text-[13px] font-medium" htmlFor="code">
        Enter the code that the CLI shows
      </label>
      <input
        id="code"
        required
        autoComplete="off"
        placeholder="ABCD-EFGH"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        className={`${inputClass} my-3 font-mono tracking-widest uppercase`}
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
    .onInitial(() => <LoadingRows />)
    .onSuccess(({ status, client_id }) => {
      if (status !== "pending")
        return <Notice title="This code was already used">Run artiflow auth login again.</Notice>
      return (
        <section className="max-w-md">
          <PageHeader title="Connect this CLI?" description="Check that your terminal shows the same code." />
          <dl className="rounded-xl border border-line bg-surface">
            <div className="px-5 py-6 text-center">
              <dt className="sr-only">Code</dt>
              <dd className="font-mono text-3xl font-medium tracking-[0.12em]">{displayCode(userCode)}</dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-line px-5 py-3.5 text-sm">
              <dt className="text-muted">Name</dt>
              <dd className="font-medium break-all">{client_id?.replace(CLI_CLIENT_PREFIX, "") ?? "Unknown"}</dd>
            </div>
          </dl>
          <p className="my-5 text-sm text-muted">
            Approve only if you just ran artiflow auth login yourself. This CLI will be able to publish, list and delete
            your artifacts.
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
