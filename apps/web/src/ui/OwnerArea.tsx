import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Link } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useState } from "react"
import { sessionAtom, signInAtom, signOutAtom } from "./api.ts"
import { Button, ErrorText, HomeLink, inputClass, Mark, Notice } from "./components.tsx"

function SignIn() {
  const [secret, setSecret] = useState("")
  const [result, signIn] = useAtom(signInAtom)
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <Mark />
      <h1 className="mt-4 text-2xl font-semibold">Sign in to Artiflow</h1>
      <p className="mt-1 text-muted">Use the owner secret you chose when you installed it.</p>
      <form
        className="mt-6 space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          signIn(secret)
        }}
      >
        <label className="block text-sm font-medium" htmlFor="secret">
          Owner secret
        </label>
        <input
          id="secret"
          type="password"
          autoComplete="current-password"
          required
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          className={inputClass}
        />
        {AsyncResult.builder(result)
          .onErrorTag("AuthRefusal", (error) => <ErrorText>{error.message}</ErrorText>)
          .orNull()}
        <Button type="submit" kind="primary" className="w-full" disabled={result.waiting}>
          Sign in
        </Button>
      </form>
    </main>
  )
}

const navigationClass =
  "rounded-md px-2.5 py-1.5 text-sm text-muted hover:text-ink [&.active]:bg-tint [&.active]:text-ink"

function Header() {
  const signOut = useAtomSet(signOutAtom)
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <HomeLink />
        <nav className="flex gap-1">
          <Link to="/" className={navigationClass}>
            Artifacts
          </Link>
          <Link to="/tokens" className={navigationClass}>
            CLI tokens
          </Link>
        </nav>
        <Button className="ml-auto" onClick={() => signOut()}>
          Sign out
        </Button>
      </div>
    </header>
  )
}

/** Shows its content to the owner, and the sign-in form to anyone else. */
export function OwnerArea({ children }: { readonly children: ReactNode }) {
  const session = useAtomValue(sessionAtom)
  return AsyncResult.builder(session)
    .onInitial(() => null)
    .onSuccess(({ signedIn }) =>
      signedIn ? (
        <>
          <Header />
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </>
      ) : (
        <SignIn />
      ),
    )
    .orElse(() => <Notice title="Artiflow could not be reached">Reload the page to try again.</Notice>)
}
