import type { CliToken } from "@artiflow/contract"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { cancelCliTokenAtom, cancelCliTokenKeys, cliTokensAtom } from "../api.ts"
import { Button, ConfirmDialog, ErrorText } from "../components.tsx"
import { formatDate } from "../format.ts"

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

export function TokensPage() {
  const tokens = useAtomValue(cliTokensAtom)
  const [cancelling, setCancelling] = useState<CliToken>()
  return (
    <>
      <h1 className="text-2xl font-semibold">CLI tokens</h1>
      <p className="mt-1 mb-6 text-muted">
        Each connected CLI has its own token. Cancel one if you stop using or trusting it.
      </p>
      {AsyncResult.builder(tokens)
        .onInitial(() => <p className="py-12 text-center text-muted">Loading…</p>)
        .onSuccess((list) =>
          list.length === 0 ? (
            <p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">
              No CLI is connected. Run <code className="text-ink">artiflow auth login {location.origin}</code>
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
              {list.map((token) => (
                <li key={token.id} className="flex items-center gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{token.name}</p>
                    <p className="text-sm text-muted">
                      Connected {formatDate(token.createdAt)}, expires {formatDate(token.expiresAt)}
                    </p>
                  </div>
                  <Button
                    kind="danger"
                    onClick={() => setCancelling(token)}
                    aria-label={`Cancel token of ${token.name}`}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          ),
        )
        .orElse(() => (
          <ErrorText>The CLI tokens could not be loaded. Reload the page to try again.</ErrorText>
        ))}
      {cancelling !== undefined && <CancelDialog token={cancelling} onClose={() => setCancelling(undefined)} />}
    </>
  )
}
