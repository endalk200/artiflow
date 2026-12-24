import type { CliToken } from "@artiflow/contract"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { SquareTerminal } from "lucide-react"
import { useState } from "react"
import { cancelCliTokenAtom, cancelCliTokenKeys, cliTokensAtom } from "../api.ts"
import {
  Button,
  columnHeadingClass,
  Commands,
  ConfirmDialog,
  ErrorText,
  LoadingRows,
  PageHeader,
} from "../components.tsx"
import { useNow } from "../useNow.ts"
import { daysUntil, formatCount, formatDate } from "../format.ts"

const columnsClass = "grid items-center gap-x-6 @2xl:grid-cols-[minmax(0,1fr)_8rem_13rem_4.5rem]"

function CancelDialog({ token, onClose }: { readonly token: CliToken; readonly onClose: () => void }) {
  const [result, cancel] = useAtom(cancelCliTokenAtom, { mode: "promiseExit" })
  const [failed, setFailed] = useState(false)
  const confirm = async () => {
    setFailed(false)
    const exit = await cancel({ payload: { id: token.id }, reactivityKeys: cancelCliTokenKeys })
    if (exit._tag === "Success") onClose()
    else setFailed(true)
  }
  return (
    <ConfirmDialog
      title={`Cancel the token of “${token.name}”?`}
      action="Cancel token"
      busy={result.waiting}
      error={failed ? "The token could not be cancelled. Reload the page and try again." : undefined}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      That CLI can no longer publish, list or delete. What it published stays.
    </ConfirmDialog>
  )
}

/** A CLI has to connect again when its token expires, so the last two weeks stand out. */
const EXPIRES_SOON_DAYS = 14

function TokenRow({
  token,
  now,
  onCancel,
}: {
  readonly token: CliToken
  readonly now: number
  readonly onCancel: () => void
}) {
  const days = daysUntil(token.expiresAt, now)
  const soon = days <= EXPIRES_SOON_DAYS
  return (
    <li className={`${columnsClass} relative gap-y-1 py-3.5 @max-2xl:pr-20`}>
      <p className="flex min-w-0 items-center gap-2.5 text-sm font-medium">
        <SquareTerminal className="size-4 shrink-0 text-muted" aria-hidden="true" />
        <span className="min-w-0 break-words">{token.name}</span>
      </p>
      <p className="text-[13px] text-muted">
        <span className="@2xl:hidden">Connected </span>
        {formatDate(token.createdAt)}
      </p>
      <p className={`text-[13px] ${soon ? "text-warning" : "text-muted"}`}>
        <span className="@2xl:hidden">Expires </span>
        {formatDate(token.expiresAt)}
        {soon && `, in ${formatCount(days, "day")}`}
      </p>
      <div className="text-right @max-2xl:absolute @max-2xl:top-3 @max-2xl:right-0">
        <Button onClick={onCancel} aria-label={`Cancel token of ${token.name}`}>
          Cancel
        </Button>
      </div>
    </li>
  )
}

export function TokensPage() {
  const tokens = useAtomValue(cliTokensAtom)
  const [cancelling, setCancelling] = useState<CliToken>()
  const now = useNow()
  return (
    <>
      <PageHeader
        title="CLI tokens"
        description="Each connected CLI has its own token. Cancel one if you stop using or trusting it."
      />
      {AsyncResult.builder(tokens)
        .onInitial(() => <LoadingRows />)
        .onSuccess((list) =>
          list.length === 0 ? (
            <div className="border-t border-line pt-7">
              <h2 className="font-semibold tracking-tight">No CLI is connected</h2>
              <p className="mt-1 mb-4 text-sm text-muted">Run this in a terminal to connect one:</p>
              <div className="max-w-xl">
                <Commands lines={[`artiflow auth login ${location.origin}`]} />
              </div>
            </div>
          ) : (
            <>
              <div className={`${columnsClass} ${columnHeadingClass} @max-2xl:hidden`} aria-hidden="true">
                <span>Name</span>
                <span>Connected</span>
                <span>Expires</span>
              </div>
              <ul className="divide-y divide-line border-b border-line @max-2xl:border-t">
                {list.map((token) => (
                  <TokenRow key={token.id} token={token} now={now} onCancel={() => setCancelling(token)} />
                ))}
              </ul>
            </>
          ),
        )
        .orElse(() => (
          <ErrorText>The CLI tokens could not be loaded. Reload the page to try again.</ErrorText>
        ))}
      {cancelling !== undefined && <CancelDialog token={cancelling} onClose={() => setCancelling(undefined)} />}
    </>
  )
}
