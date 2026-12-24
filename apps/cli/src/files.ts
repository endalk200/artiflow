import { FilePath } from "@artiflow/contract"
import { Effect, FileSystem, Option, Path } from "effect"
import type { LocalFile } from "./Artiflow.ts"
import { CliFailure } from "./CliFailure.ts"

const TEXT_TYPES = new Map(
  Object.entries({
    css: "text/css",
    csv: "text/csv",
    htm: "text/html",
    html: "text/html",
    js: "text/javascript",
    json: "application/json",
    map: "application/json",
    md: "text/markdown",
    mjs: "text/javascript",
    svg: "image/svg+xml",
    txt: "text/plain",
    xml: "application/xml",
  }),
)

const BINARY_TYPES = new Map(
  Object.entries({
    avif: "image/avif",
    gif: "image/gif",
    ico: "image/x-icon",
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    m4a: "audio/mp4",
    mov: "video/quicktime",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    otf: "font/otf",
    pdf: "application/pdf",
    png: "image/png",
    ttf: "font/ttf",
    wasm: "application/wasm",
    wav: "audio/wav",
    webm: "video/webm",
    webp: "image/webp",
    woff: "font/woff",
    woff2: "font/woff2",
  }),
)

export const contentTypeOf = (path: string): string => {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ""
  const text = TEXT_TYPES.get(extension)
  return text === undefined ? (BINARY_TYPES.get(extension) ?? "application/octet-stream") : `${text}; charset=utf-8`
}

export interface CollectedFiles {
  readonly files: ReadonlyArray<LocalFile>
  /** Names that were left out: hidden files, dependencies and links. */
  readonly skipped: ReadonlyArray<string>
  readonly isFolder: boolean
  readonly name: string
}

const cannotRead = (location: string) => () => new CliFailure({ reason: `Could not read ${location}` })

/**
 * Finds the files to publish. Hidden files are left out because they often hold secrets, such as `.env`, and links are
 * left out because they can point outside the folder.
 */
export const collectFiles = Effect.fn("collectFiles")(function* (target: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.resolve(target)

  const describe = Effect.fnUntraced(function* (location: string, relative: string, size: number) {
    const filePath = FilePath.makeOption(relative)
    if (Option.isNone(filePath))
      return yield* new CliFailure({ reason: `Artiflow cannot use the file name ${relative}` })
    return { path: filePath.value, size, contentType: contentTypeOf(relative), location } satisfies LocalFile
  })

  const info = yield* fs
    .stat(root)
    .pipe(Effect.mapError(() => new CliFailure({ reason: `There is no file or folder at ${target}` })))
  const name = path.basename(root)
  if (info.type === "File") {
    return { files: [yield* describe(root, name, Number(info.size))], skipped: [], isFolder: false, name }
  }

  const files: Array<LocalFile> = []
  const skipped: Array<string> = []
  const pending = [""]
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    const location = path.join(root, folder)
    const names = yield* fs.readDirectory(location).pipe(Effect.mapError(cannotRead(location)))
    for (const child of names.toSorted()) {
      const relative = folder === "" ? child : `${folder}/${child}`
      const childLocation = path.join(root, relative)
      const isLink = Option.isSome(yield* Effect.option(fs.readLink(childLocation)))
      if (child.startsWith(".") || child === "node_modules" || isLink) {
        skipped.push(relative)
        continue
      }
      const childInfo = yield* fs.stat(childLocation).pipe(Effect.mapError(cannotRead(childLocation)))
      if (childInfo.type === "Directory") pending.push(relative)
      else if (childInfo.type === "File") files.push(yield* describe(childLocation, relative, Number(childInfo.size)))
    }
  }
  if (files.length === 0) return yield* new CliFailure({ reason: `There are no files to publish in ${target}` })
  return { files, skipped, isFolder: true, name } satisfies CollectedFiles
})

/** A single file opens itself. A folder opens the chosen file, or its `index.html` when it has one. */
export const chooseEntry = (collected: CollectedFiles, chosen: Option.Option<string>) =>
  Effect.suspend(() => {
    const wanted = Option.getOrElse(chosen, () => "index.html").replace(/^\.\//, "")
    const match = collected.files.find((file) => file.path === wanted)
    if (match !== undefined) return Effect.succeed(match)
    if (Option.isSome(chosen)) return new CliFailure({ reason: `There is no ${chosen.value} in ${collected.name}` })
    return Effect.succeed(collected.isFolder ? undefined : collected.files[0])
  })

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }

export const titleFromHtml = (html: string): string | undefined => {
  const title = /<title[^>]*>([^<]*)<\/title>/i
    .exec(html)?.[1]
    ?.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/\s+/g, " ")
    .trim()
  return title === "" ? undefined : title
}

/** The given title, then the page's own title, then the name of the file or folder. */
export const chooseTitle = Effect.fn("chooseTitle")(function* (
  collected: CollectedFiles,
  entry: LocalFile | undefined,
  given: Option.Option<string>,
) {
  if (Option.isSome(given)) return given.value
  const fs = yield* FileSystem.FileSystem
  const isHtml = entry?.contentType.startsWith("text/html") === true
  const html = isHtml ? yield* fs.readFileString(entry.location).pipe(Effect.orElseSucceed(() => "")) : ""
  return (titleFromHtml(html) ?? collected.name).slice(0, 200)
})
