import { useEffect, useRef } from "react"

/** From where the water arrives, over the edge where it catches the light, to where it has fallen. */
const DARK_COLORS = [
  "rgb(74 92 140 / 0)",
  "rgb(116 142 214 / 0.34)",
  "rgb(240 212 184 / 0.4)",
  "rgb(214 122 82 / 0.42)",
]
const LIGHT_COLORS = ["rgb(150 166 208 / 0)", "rgb(72 98 180 / 0.36)", "rgb(176 112 84 / 0.4)", "rgb(178 84 54 / 0.44)"]

const STEPS = 120
const TURN = 2 * Math.PI

interface Point {
  readonly x: number
  readonly y: number
}
/** Where a thread is, for its place in the sheet and the distance along it, both from 0 to 1. */
type Shape = (thread: number, along: number) => Point

/** Moves a thread away from its place in the sheet. Threads that cross each other look like folds. */
const fold = (thread: number, along: number) =>
  thread +
  (0.35 + 0.65 * Math.sin(Math.PI * along)) *
    (0.13 * Math.sin(TURN * (1.1 * thread + 0.9 * along)) +
      0.075 * Math.sin(TURN * (2.3 * thread - 1.7 * along) + 1) +
      0.03 * Math.sin(TURN * (5 * thread - 2.2 * along) + 2))

/** Arrives from the left and falls over a rounded edge, like the bands of the mark. */
const fallingSheet = (width: number, height: number): Shape => {
  const size = Math.max(height, width * 0.6)
  const center = { x: width * 0.42, y: size * 0.98 }
  const innerRadius = size * 0.2
  const thickness = size * 0.62
  const arrival = center.x + 40
  const bend = ((innerRadius + thickness / 2) * Math.PI) / 2
  const length = arrival + bend + size * 0.5
  return (thread, along) => {
    const distance = along * length
    const radius = innerRadius + thickness * fold(thread, along)
    if (distance < arrival) return { x: distance - 40, y: center.y - radius }
    if (distance > arrival + bend) return { x: center.x + radius, y: center.y + distance - arrival - bend }
    const angle = ((distance - arrival) / bend) * (Math.PI / 2)
    return { x: center.x + radius * Math.sin(angle), y: center.y - radius * Math.cos(angle) }
  }
}

/** Runs from side to side, for a box that is too shallow to fall in. */
const stream =
  (width: number, height: number): Shape =>
  (thread, along) => ({
    x: along * width,
    y: height * (0.06 + 0.62 * fold(thread, along) + 0.22 * along * along),
  })

const draw = (context: CanvasRenderingContext2D, width: number, height: number, dark: boolean) => {
  const shallow = width > 2 * height
  // Threads that are packed too tightly for the pixels of a screen shimmer.
  const threads = Math.min(150, Math.round(height / 2))
  const pointAt = shallow ? stream(width, height) : fallingSheet(width, height)
  const gradient = context.createLinearGradient(0, shallow ? 0 : height * 0.35, width, shallow ? 0 : height)
  const colors = dark ? DARK_COLORS : LIGHT_COLORS
  colors.forEach((color, index) => gradient.addColorStop([0.04, 0.42, 0.72, 1][index] ?? 1, color))

  context.clearRect(0, 0, width, height)
  // Threads that lie on top of each other add up, to light on a dark page and to ink on a light one.
  context.globalCompositeOperation = dark ? "lighter" : "multiply"
  context.strokeStyle = gradient
  context.lineWidth = 0.8
  for (let index = 0; index < threads; index++) {
    const thread = index / (threads - 1)
    context.globalAlpha = 0.25 + 0.75 * Math.sin(Math.PI * thread)
    context.beginPath()
    for (let step = 0; step <= STEPS; step++) {
      const { x, y } = pointAt(thread, step / STEPS)
      context.lineTo(x, y)
    }
    context.stroke()
  }
}

/** Decoration that fills its box, which the class name must position. */
export function Spillway({ className }: { readonly className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext("2d")
    if (element === null || context === null || context === undefined) return
    const darkMode = matchMedia("(prefers-color-scheme: dark)")
    const redraw = () => {
      const { clientWidth: width, clientHeight: height } = element
      // The box has no size while the layout hides it.
      if (width === 0 || height === 0) return
      element.width = width * devicePixelRatio
      element.height = height * devicePixelRatio
      context.scale(devicePixelRatio, devicePixelRatio)
      draw(context, width, height, darkMode.matches)
    }
    const observer = new ResizeObserver(redraw)
    observer.observe(element)
    darkMode.addEventListener("change", redraw)
    return () => {
      observer.disconnect()
      darkMode.removeEventListener("change", redraw)
    }
  }, [])
  return <canvas ref={canvas} aria-hidden="true" className={`pointer-events-none ${className}`} />
}
