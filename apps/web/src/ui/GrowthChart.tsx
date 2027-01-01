import type { StoredArtifact } from "@artiflow/contract"
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react"
import { formatDate, formatSize } from "./format.ts"
import { type DayUsage, earlierSize, sumOf, usageByDay } from "./storage.ts"
import { useNow } from "./useNow.ts"

const DAYS = 90
const TICKS = [30, 60, 90] as const
const HEIGHT = 240
const TOP = 10
const LEFT = 52
const ADDED = 2
const DETAILS_WIDTH = 224

const shortDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" })

const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (ref.current === null) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/** A round number at or above the largest value, which divides into four round steps. */
const ceiling = (bytes: number) => {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1000, bytes)))
  return ([1, 2, 4, 6, 8, 10].find((step) => step * magnitude >= bytes) ?? 10) * magnitude
}

function Legend({ artifacts }: { readonly artifacts: ReadonlyArray<StoredArtifact> }) {
  const earlier = sumOf(artifacts, earlierSize)
  const total = sumOf(artifacts, ({ revisions }) => sumOf(revisions, ({ size }) => size))
  const series = [
    ["Latest revisions", "bg-latest", total - earlier],
    ["Earlier revisions", "bg-earlier", earlier],
  ] as const
  return (
    <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
      {series.map(([name, color, size]) => (
        <li key={name}>
          <span className={`mr-2 inline-block size-2.5 rounded-[3px] ${color}`} aria-hidden="true" />
          {name} <span className="ml-1 font-mono text-xs text-muted">{formatSize(size)}</span>
        </li>
      ))}
    </ul>
  )
}

/** The same as `DayDetails`, for a screen reader. */
const describeDay = (day: DayUsage) => {
  const used = `${formatDate(day.start)}: ${formatSize(day.total)} used, ${formatSize(day.total - day.latest)} earlier revisions`
  const added = day.added.slice(0, ADDED).map(({ title, size }) => `${formatSize(size)} ${title}`)
  const unlisted = day.added.length - ADDED
  return added.length === 0
    ? used
    : `${used}, published ${added.join(", ")}${unlisted > 0 ? `, and ${unlisted} more` : ""}`
}

function DayDetails({ day, x, width }: { readonly day: DayUsage; readonly x: number; readonly width: number }) {
  // A phone has no room for it beside every day, so there it can cover the line.
  const fit = (offset: number) => Math.max(0, Math.min(offset, width - DETAILS_WIDTH))
  const unlisted = day.added.length - ADDED
  return (
    <div
      className="pointer-events-none absolute top-3 z-10 w-max rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs leading-5 shadow-lg shadow-black/10"
      style={{ maxWidth: DETAILS_WIDTH, ...(x < width / 2 ? { left: fit(x + 14) } : { right: fit(width - x + 14) }) }}
    >
      <p className="text-muted">{formatDate(day.start)}</p>
      <p>
        <span className="font-mono">{formatSize(day.total)}</span> used,{" "}
        <span className="font-mono">{formatSize(day.total - day.latest)}</span> earlier revisions
      </p>
      {day.added.slice(0, ADDED).map(({ id, title, size }) => (
        <p key={id} className="truncate">
          <span className="font-mono">+{formatSize(size)}</span> {title}
        </p>
      ))}
      {unlisted > 0 && <p className="text-muted">and {unlisted} more</p>}
    </div>
  )
}

/** How the used space grew, split into the latest revisions and the earlier ones. */
export function GrowthChart({ artifacts }: { readonly artifacts: ReadonlyArray<StoredArtifact> }) {
  const [ref, width] = useWidth()
  const [pointed, setPointed] = useState<number>()
  const now = useNow()
  const today = new Date(now).setHours(0, 0, 0, 0)
  const days = useMemo(() => usageByDay(artifacts, today, DAYS), [artifacts, today])

  const plot = Math.max(1, width - LEFT)
  const top = ceiling(Math.max(...days.map(({ total }) => total)))
  const x = (index: number) => LEFT + (index / DAYS) * plot
  const y = (bytes: number) => TOP + (1 - bytes / top) * (HEIGHT - TOP)
  const totals = days.map(({ total }, index) => `${x(index)} ${y(total)}`)
  const latest = days.map((day, index) => `${x(index)} ${y(day.latest)}`)
  const day = pointed === undefined ? undefined : days[pointed]
  const described = day ?? days.at(-1)
  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setPointed(Math.round(Math.min(1, Math.max(0, (event.clientX - box.left - LEFT) / plot)) * DAYS))
  }
  return (
    <>
      <div ref={ref} className="relative">
        {/* Goes through the days with the keyboard. A pointer uses the picture itself. */}
        <input
          type="range"
          aria-label="Day"
          min={0}
          max={DAYS}
          value={pointed ?? DAYS}
          aria-valuetext={described && describeDay(described)}
          onChange={(event) => setPointed(event.target.valueAsNumber)}
          onFocus={() => setPointed(DAYS)}
          onBlur={() => setPointed(undefined)}
          className="peer pointer-events-none absolute inset-0 size-full opacity-0"
        />
        <svg
          width={width}
          height={HEIGHT + 26}
          className="block touch-pan-y overflow-visible rounded-sm fill-muted text-[11px] outline-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
          role="img"
          aria-label={`Space used over the last ${DAYS} days, from ${formatSize(days[0]?.total ?? 0)} to ${formatSize(days.at(-1)?.total ?? 0)}`}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setPointed(undefined)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((step) => (
            <g key={step}>
              <line x1={LEFT} x2={width} y1={y(top * step)} y2={y(top * step)} className="stroke-line" />
              <text x={LEFT - 10} y={y(top * step) + 4} textAnchor="end">
                {step === 0 ? "0" : formatSize(top * step).replace(".0 ", " ")}
              </text>
            </g>
          ))}
          <path d={`M${latest.join("L")}L${width} ${y(0)}L${LEFT} ${y(0)}Z`} className="fill-latest" opacity="0.3" />
          <path d={`M${totals.join("L")}L${latest.toReversed().join("L")}Z`} className="fill-earlier" opacity="0.3" />
          <g fill="none" strokeWidth="2" strokeLinejoin="round">
            <path d={`M${totals.join("L")}`} className="stroke-earlier" />
            <path d={`M${latest.join("L")}`} className="stroke-latest" />
          </g>
          {TICKS.map((ago) => (
            <text key={ago} x={x(DAYS - ago)} y={HEIGHT + 20} textAnchor={ago === DAYS ? "start" : "middle"}>
              {shortDate.format(days[DAYS - ago]?.start)}
            </text>
          ))}
          <text x={width} y={HEIGHT + 20} textAnchor="end">
            Today
          </text>
          {day !== undefined && pointed !== undefined && (
            <g className="stroke-page" strokeWidth="2">
              <line x1={x(pointed)} x2={x(pointed)} y1={TOP} y2={HEIGHT} className="stroke-muted" strokeWidth="1" />
              <circle cx={x(pointed)} cy={y(day.total)} r="4.5" className="fill-earlier" />
              <circle cx={x(pointed)} cy={y(day.latest)} r="4.5" className="fill-latest" />
            </g>
          )}
        </svg>
        {day !== undefined && pointed !== undefined && <DayDetails day={day} x={x(pointed)} width={width} />}
      </div>
      <Legend artifacts={artifacts} />
      <p className="mt-2 text-[13px] text-muted">Only counts what is still stored.</p>
    </>
  )
}
