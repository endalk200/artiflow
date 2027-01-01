import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Link } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { HardDrive, KeyRound, LayoutList, LogOut, SquareTerminal } from "lucide-react"
import { type ReactNode, useState } from "react"
import { sessionAtom, signInAtom, signOutAtom } from "./api.ts"
import { Button, ErrorText, FullPageNotice, HomeLink, inputClass, Mark } from "./components.tsx"
import { Spillway } from "./Spillway.tsx"

function SignIn() {
  const [secret, setSecret] = useState("")
  const [result, signIn] = useAtom(signInAtom)
  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[minmax(26rem,2fr)_3fr]">
      <Spillway className="absolute inset-x-0 top-0 h-44 w-full lg:hidden" />
      <main className="relative mx-auto flex w-full max-w-sm flex-col justify-center px-5 py-12">
        <Mark className="size-10" />
        <h1 className="mt-6 text-[28px] leading-tight font-semibold tracking-[-0.02em]">Sign in to Artiflow</h1>
        <p className="mt-2 text-sm text-muted">Use the owner secret you chose when you installed it.</p>
        <form
          className="mt-8 space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            signIn(secret)
          }}
        >
          <label className="block text-[13px] font-medium" htmlFor="secret">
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
      <div className="relative overflow-hidden border-l border-line bg-rail max-lg:hidden">
        <Spillway className="absolute inset-0 size-full" />
      </div>
    </div>
  )
}

const navigationClass =
  "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap text-muted transition-colors hover:text-ink md:h-8 [&.active]:bg-raised [&.active]:text-ink"

/** A bar above the page on a phone, and a column beside it on anything wider. */
function Navigation() {
  const signOut = useAtomSet(signOutAtom)
  return (
    <header className="z-20 flex flex-wrap items-center gap-x-2 border-b border-line bg-rail px-4 pt-2 md:sticky md:top-0 md:h-dvh md:flex-col md:flex-nowrap md:items-stretch md:border-r md:border-b-0 md:px-3 md:py-3">
      <div className="flex h-10 items-center md:px-2">
        <HomeLink />
      </div>
      <nav className="-mx-2 flex gap-0.5 pb-2 max-md:order-last max-md:w-[calc(100%+1rem)] max-md:overflow-x-auto md:mx-0 md:mt-4 md:flex-1 md:flex-col md:pb-0">
        <Link to="/" className={navigationClass}>
          <LayoutList className="size-4 max-sm:hidden" aria-hidden="true" />
          Artifacts
        </Link>
        <Link to="/storage" className={navigationClass}>
          <HardDrive className="size-4 max-sm:hidden" aria-hidden="true" />
          Storage
        </Link>
        <Link to="/tokens" className={navigationClass}>
          <KeyRound className="size-4 max-sm:hidden" aria-hidden="true" />
          CLI tokens
        </Link>
        <Link to="/connect" className={`${navigationClass} md:mt-auto`}>
          <SquareTerminal className="size-4 max-sm:hidden" aria-hidden="true" />
          Connect a CLI
        </Link>
      </nav>
      <button type="button" onClick={() => signOut()} className={`${navigationClass} max-md:-mr-2 max-md:ml-auto`}>
        <LogOut className="size-4" aria-hidden="true" />
        Sign out
      </button>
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
        <div className="min-h-dvh md:grid md:grid-cols-[13.5rem_minmax(0,1fr)]">
          <Navigation />
          <div className="relative min-w-0 overflow-x-clip">
            <Spillway className="absolute top-0 right-0 h-[8.5rem] w-[min(60rem,75%)] opacity-60 [mask-image:linear-gradient(to_bottom,black_55%,transparent)] max-lg:hidden" />
            <main className="relative mx-auto @container max-w-6xl px-4 py-8 md:px-8 md:py-12">{children}</main>
          </div>
        </div>
      ) : (
        <SignIn />
      ),
    )
    .orElse(() => <FullPageNotice title="Artiflow could not be reached">Reload the page to try again.</FullPageNotice>)
}
