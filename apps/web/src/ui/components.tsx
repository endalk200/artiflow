import { Link } from "@tanstack/react-router"
import { Check, Copy, Minus, X } from "lucide-react"
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

const BUTTON_STYLES = {
  primary: "bg-primary text-on-primary hover:opacity-90",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-raised",
  danger: "border border-danger/40 bg-danger-tint text-danger hover:border-danger",
} as const

const buttonClass = (kind: keyof typeof BUTTON_STYLES) =>
  `inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors ${BUTTON_STYLES[kind]}`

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

const ICON_BUTTON_STYLES = {
  plain: "hover:bg-raised hover:text-ink",
  danger: "hover:bg-danger-tint hover:text-danger",
} as const

/** A button that shows only an icon, so it needs a name for screen readers and as a tooltip. */
export function IconButton({
  name,
  kind = "plain",
  ...props
}: Omit<ComponentProps<"button">, "name"> & {
  readonly name: string
  readonly kind?: keyof typeof ICON_BUTTON_STYLES
}) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      className={`inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted transition-colors md:size-8 ${ICON_BUTTON_STYLES[kind]}`}
      {...props}
    />
  )
}

/** A button in the bar above a list, for what is selected there. */
export function BarButton({ danger = false, ...props }: ComponentProps<"button"> & { readonly danger?: boolean }) {
  return (
    <button
      type="button"
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors ${danger ? "enabled:hover:bg-danger-tint enabled:hover:text-danger" : "enabled:hover:bg-raised"}`}
      {...props}
    />
  )
}

type CopyState = "idle" | "copied" | "failed"
const COPY_ICONS = { idle: Copy, copied: Check, failed: X } as const

const useCopy = (text: string) => {
  const [state, setState] = useState<CopyState>("idle")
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
  return { state, copy, Icon: COPY_ICONS[state] }
}

const copyMessage = (state: CopyState) =>
  state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : undefined

export function CopyButton({ text, children }: { readonly text: string; readonly children: ReactNode }) {
  const { state, copy, Icon } = useCopy(text)
  return (
    <Button onClick={copy}>
      <Icon className="size-3.5" aria-hidden="true" />
      <span aria-live="polite">{copyMessage(state) ?? children}</span>
    </Button>
  )
}

export function CopyIconButton({ text, name }: { readonly text: string; readonly name: string }) {
  const { state, copy, Icon } = useCopy(text)
  return (
    <>
      <IconButton name={copyMessage(state) ?? name} onClick={copy}>
        <Icon className={`size-4 ${state === "copied" ? "text-ok" : ""}`} aria-hidden="true" />
      </IconButton>
      <span className="sr-only" aria-live="polite">
        {copyMessage(state)}
      </span>
    </>
  )
}

/** Commands to run in a terminal, one per line, each with its own copy button. */
export function Commands({ lines }: { readonly lines: ReadonlyArray<string> }) {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-left font-mono text-[13px] text-ink">
      {lines.map((line) => (
        <li key={line} className="flex items-center gap-3 py-1.5 pr-1.5 pl-4">
          <span className="text-muted select-none" aria-hidden="true">
            $
          </span>
          <code className="min-w-0 flex-1 py-1 break-words">{line}</code>
          <CopyIconButton text={line} name="Copy command" />
        </li>
      ))}
    </ul>
  )
}

export function Mark({ className = "size-6" }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
      <path d="M8 8h16a32 32 0 0 1 32 32v16h-8V40a24 24 0 0 0-24-24H8Z" />
      <path d="M8 20h16a20 20 0 0 1 20 20v16h-8V40a12 12 0 0 0-12-12H8Z" />
      <path d="M8 32h16a8 8 0 0 1 8 8v16h-8V40H8Z" />
    </svg>
  )
}

export function HomeLink() {
  return (
    <Link to="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
      <Mark />
      Artiflow
    </Link>
  )
}

export function PageHeader(props: {
  readonly title: string
  readonly description: string
  readonly children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-5 pb-7">
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em]">{props.title}</h1>
        <p className="mt-1.5 max-w-prose text-sm text-muted">{props.description}</p>
      </div>
      {props.children}
    </div>
  )
}

/** The small headings above a list that lines up in columns. */
export const columnHeadingClass = "border-y border-line py-2.5 font-mono text-xs text-muted"

/** Stands in for a list while it loads. */
export function LoadingRows() {
  return (
    <div className="animate-late divide-y divide-line border-y border-line">
      <output className="sr-only">Loading…</output>
      {["w-56", "w-72", "w-48", "w-64"].map((width) => (
        <div key={width} className="space-y-2.5 py-4.5">
          <div className={`h-3.5 max-w-full rounded bg-raised ${width}`} />
          <div className="h-3 w-32 rounded bg-raised" />
        </div>
      ))}
    </div>
  )
}

/** A short message in place of a page's content. */
export function Notice({ title, children }: { readonly title: string; readonly children?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-24 text-center">
      <h1 className="text-xl font-semibold tracking-tight text-balance">{title}</h1>
      {children !== undefined && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  )
}

/** A message that takes the whole window, for when there is no page to show around it. */
export function FullPageNotice(props: ComponentProps<typeof Notice>) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center">
      <Mark className="size-9" />
      <div className="-mt-18 w-full">
        <Notice {...props} />
      </div>
    </main>
  )
}

export function ErrorText({ children }: { readonly children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  )
}

export const inputClass =
  "h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-base transition-colors placeholder:text-muted hover:border-muted md:h-9 md:text-sm"

/** A checkbox with room around it, so that it is easy to hit. The space it takes in the layout is only the box. */
export function Checkbox({
  ref,
  name,
  checked,
  indeterminate = false,
  onChange,
}: {
  readonly ref?: Ref<HTMLInputElement | null>
  readonly name: string
  readonly checked: boolean
  /** Only some of what this checkbox stands for is checked. */
  readonly indeterminate?: boolean
  readonly onChange: (checked: boolean, shiftKey: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(ref, () => input.current)
  useEffect(() => {
    if (input.current !== null) input.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <span className="relative flex size-4 shrink-0">
      <input
        ref={input}
        type="checkbox"
        aria-label={name}
        checked={checked}
        // Shift selects a range here, and must not select the text in between as well.
        onMouseDown={(event) => event.shiftKey && event.preventDefault()}
        onChange={(event) =>
          onChange(event.target.checked, event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey)
        }
        className="peer absolute -inset-2.5 z-10 cursor-pointer appearance-none outline-none"
      />
      <span className="absolute inset-0 rounded-[0.25rem] border border-muted/60 bg-surface transition-colors peer-checked:border-primary peer-checked:bg-primary peer-indeterminate:border-primary peer-indeterminate:bg-primary peer-hover:border-muted peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent" />
      <Check
        className="absolute inset-0 m-auto size-3 stroke-3 text-on-primary opacity-0 peer-checked:opacity-100 peer-indeterminate:opacity-0"
        aria-hidden="true"
      />
      <Minus
        className="absolute inset-0 m-auto size-3 stroke-3 text-on-primary opacity-0 peer-indeterminate:opacity-100"
        aria-hidden="true"
      />
    </span>
  )
}

/**
 * A window in front of the page. It opens as soon as it is shown, and Escape closes it. While it is busy it stays, so
 * that nobody leaves in the belief that this stops the work.
 */
export function Dialog(props: {
  readonly title: string
  readonly children: ReactNode
  readonly busy: boolean
  readonly onClose: () => void
  /** The buttons at the bottom. */
  readonly actions: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // Closed before it leaves the page, because only then the browser returns the focus to where it was.
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  const { busy } = props
  useEffect(() => {
    if (!busy) return
    // Chrome closes a dialog at the second Escape, whatever the cancel event says. The whole page is watched, because
    // the focus leaves the dialog when the button that had it is disabled.
    const stay = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault()
    }
    document.addEventListener("keydown", stay)
    return () => document.removeEventListener("keydown", stay)
  }, [busy])
  return (
    <dialog
      ref={dialog}
      // The event arrives late, when this can already be gone or open again.
      onClose={(event) => event.currentTarget.isConnected && !event.currentTarget.open && props.onClose()}
      onCancel={(event) => busy && event.preventDefault()}
      aria-labelledby={titleId}
      className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded-xl border border-line-strong bg-surface text-ink shadow-2xl shadow-black/20"
    >
      <div className="p-5">
        <h2 id={titleId} className="font-semibold tracking-tight break-words">
          {props.title}
        </h2>
        {props.children}
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">{props.actions}</div>
    </dialog>
  )
}

/** Asks before something that cannot be undone. The answer that changes nothing comes first, so it has the focus. */
export function ConfirmDialog(props: {
  readonly title: string
  readonly children: ReactNode
  readonly action: string
  /** The answer that changes nothing. */
  readonly decline?: string
  readonly busy: boolean
  readonly error: string | undefined
  readonly onConfirm: () => void
  readonly onClose: () => void
}) {
  return (
    <Dialog
      title={props.title}
      busy={props.busy}
      onClose={props.onClose}
      actions={
        <>
          <Button onClick={props.onClose} disabled={props.busy}>
            {props.decline ?? "Keep it"}
          </Button>
          <Button kind="danger" onClick={props.onConfirm} disabled={props.busy}>
            {props.action}
          </Button>
        </>
      }
    >
      <div className="mt-1.5 text-sm break-words text-muted">{props.children}</div>
      {props.error !== undefined && (
        <div className="mt-3">
          <ErrorText>{props.error}</ErrorText>
        </div>
      )}
    </Dialog>
  )
}
