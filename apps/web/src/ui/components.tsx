import { Link } from "@tanstack/react-router"
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react"

const BUTTON_STYLES = {
  primary: "bg-accent text-on-accent hover:opacity-90",
  secondary: "border border-line bg-surface hover:bg-tint",
  danger: "border border-line bg-surface text-danger hover:bg-tint",
} as const

const buttonClass = (kind: keyof typeof BUTTON_STYLES) =>
  `inline-flex h-9 items-center justify-center rounded-md px-3.5 text-sm font-medium whitespace-nowrap ${BUTTON_STYLES[kind]}`

export function Button({
  kind = "secondary",
  className = "",
  ...props
}: ComponentProps<"button"> & { readonly kind?: keyof typeof BUTTON_STYLES }) {
  return <button type="button" className={`${buttonClass(kind)} ${className}`} {...props} />
}

export function ButtonLink({ children, ...props }: ComponentProps<"a">) {
  return (
    <a className={buttonClass("secondary")} {...props}>
      {children}
    </a>
  )
}

export function CopyButton({ text, children }: { readonly text: string; readonly children: ReactNode }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  useEffect(() => {
    if (state === "idle") return
    const timer = setTimeout(() => setState("idle"), 2000)
    return () => clearTimeout(timer)
  }, [state])
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => setState("copied"),
      () => setState("failed"),
    )
  }
  return (
    <Button onClick={copy}>
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : children}</span>
    </Button>
  )
}

export function Mark() {
  return (
    <svg viewBox="0 0 64 64" className="size-6" fill="currentColor" aria-hidden="true">
      <path d="M8 8h16a32 32 0 0 1 32 32v16h-8V40a24 24 0 0 0-24-24H8Z" />
      <path d="M8 20h16a20 20 0 0 1 20 20v16h-8V40a12 12 0 0 0-12-12H8Z" />
      <path d="M8 32h16a8 8 0 0 1 8 8v16h-8V40H8Z" />
    </svg>
  )
}

export function HomeLink() {
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold">
      <Mark />
      Artiflow
    </Link>
  )
}

/** A short message in place of a page's content. */
export function Notice({ title, children }: { readonly title: string; readonly children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      {children !== undefined && <div className="mt-2 text-muted">{children}</div>}
    </div>
  )
}

export function ErrorText({ children }: { readonly children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  )
}

export const inputClass = "h-9 w-full rounded-md border border-line bg-surface px-3 text-sm placeholder:text-muted"

/** Asks before something that cannot be undone. */
export function ConfirmDialog(props: {
  readonly title: string
  readonly children: ReactNode
  readonly action: string
  readonly busy: boolean
  readonly error: string | undefined
  readonly onConfirm: () => void
  readonly onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog
      ref={dialog}
      onClose={props.onClose}
      aria-labelledby="confirm-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink"
    >
      <h2 id="confirm-title" className="text-lg font-semibold">
        {props.title}
      </h2>
      <div className="mt-2 text-sm text-muted">{props.children}</div>
      {props.error !== undefined && (
        <div className="mt-3">
          <ErrorText>{props.error}</ErrorText>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={props.onClose} autoFocus>
          Keep it
        </Button>
        <Button kind="danger" onClick={props.onConfirm} disabled={props.busy}>
          {props.action}
        </Button>
      </div>
    </dialog>
  )
}
