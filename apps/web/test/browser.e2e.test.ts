import { mkdir } from "node:fs/promises"
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core"
import { afterAll, beforeAll, it } from "vitest"
import { connectCli, publish, requestDeviceCode, revise, rpc, signIn, type Credentials } from "./api.ts"
import { OWNER_SECRET, startWorker } from "./startWorker.ts"

let origin: string
let stop: () => Promise<void>
let sql: (command: string) => Promise<unknown>
let chrome: Browser
let owner: Credentials
const shots = process.env["SCREENSHOTS"]

beforeAll(async () => {
  const [worker, browser] = await Promise.all([
    startWorker({}, { withInterface: true }),
    // Uses the installed Chrome, so that nobody has to download a browser to run the tests.
    chromium.launch({ channel: "chrome" }),
  ])
  origin = worker.origin
  stop = worker.stop
  sql = worker.sql
  chrome = browser
  owner = (await signIn(origin)).browser
  if (shots !== undefined) await mkdir(shots, { recursive: true })
})
afterAll(async () => {
  await chrome?.close()
  await stop?.()
})

const shoot = async (page: Page, name: string) => {
  if (shots !== undefined) await page.screenshot({ path: `${shots}/${name}.png` })
}

/** Opens a page and fails the test when the page itself reports an error, such as a blocked script. */
const open = async (context: BrowserContext, path: string) => {
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const problems: Array<string> = []
  page.on("pageerror", (error) => problems.push(String(error)))
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text())
  })
  await page.goto(`${origin}${path}`)
  return { page, problems }
}

/** Reuses one session, because signing in is limited to a few attempts per minute. */
const signedInContext = async () => {
  const context = await chrome.newContext({ viewport: { width: 1200, height: 800 } })
  const [name = "", ...value] = (owner["cookie"] ?? "").split("=")
  await context.addCookies([{ name, value: value.join("="), url: origin, httpOnly: true, sameSite: "Lax" }])
  return context
}

const HOSTILE = (victim: string) => `<!doctype html><title>Hostile</title><pre id="out">running</pre><script>
const attempt = async (name, run) => { try { return name + "=" + await run() } catch (error) { return name + "=blocked" } }
const call = (tag, payload, contentType, mode) => fetch("/api/rpc/", {
  method: "POST", credentials: "include", mode, headers: { "content-type": contentType },
  body: JSON.stringify([{ _tag: "Request", id: "1", tag, payload, headers: [] }]),
})
Promise.all([
  attempt("cookie", () => document.cookie || "empty"),
  attempt("storage", () => localStorage.length),
  attempt("parent", () => parent === window ? "blocked" : parent.document.title),
  attempt("read", async () => (await call("ListArtifacts", { filter: {}, cursor: null }, "application/json", "cors")).status),
  attempt("delete", async () => { await call("DeleteArtifact", { id: "${victim}" }, "text/plain", "no-cors"); return "sent" }),
]).then((lines) => { document.getElementById("out").textContent = lines.join(" ") })
</script>`

it.concurrent("keeps an artifact's scripts away from the signed-in owner", async ({ expect }) => {
  const victim = await publish(origin, owner, [{ path: "a.txt", contentType: "text/plain", body: "precious" }])
  const hostile = await publish(origin, owner, [
    { path: "index.html", contentType: "text/html; charset=utf-8", body: HOSTILE(victim.id) },
  ])
  const context = await signedInContext()
  const expected = "cookie=blocked storage=blocked parent=blocked read=blocked delete=sent"

  const inside = await context.newPage()
  await inside.goto(`${origin}/a/${hostile.id}`)
  const frame = inside.frameLocator("iframe").locator("#out")
  await expect.poll(() => frame.textContent()).toBe(expected)

  const alone = await context.newPage()
  await alone.goto(`${origin}/c/${hostile.id}/`)
  await expect.poll(() => alone.locator("#out").textContent()).toBe(expected)

  // The blind request reached the server, which must have refused it.
  expect((await fetch(`${origin}/c/${victim.id}/`)).status).toBe(200)
  await context.close()
})

it.concurrent("runs modules, styles and data that belong to the artifact", async ({ expect }) => {
  const artifact = await publish(origin, owner, [
    {
      path: "index.html",
      contentType: "text/html; charset=utf-8",
      body: '<link rel="stylesheet" href="css/a.css"><p id="out"></p><script type="module" src="js/a.js"></script>',
    },
    { path: "css/a.css", contentType: "text/css", body: "p { color: rgb(1, 2, 3) }" },
    {
      path: "js/a.js",
      contentType: "text/javascript",
      body: 'import { word } from "./b.js"\nconst data = await (await fetch("data.json")).json()\ndocument.getElementById("out").textContent = word + data.n',
    },
    { path: "js/b.js", contentType: "text/javascript", body: 'export const word = "answer "' },
    { path: "data.json", contentType: "application/json", body: '{"n":42}' },
  ])
  const context = await chrome.newContext()
  const { page, problems } = await open(context, `/a/${artifact.id}`)
  const out = page.frameLocator("iframe").locator("#out")
  await expect.poll(() => out.textContent()).toBe("answer 42")
  expect(await out.evaluate((element) => getComputedStyle(element).color)).toBe("rgb(1, 2, 3)")
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("keeps showing one revision while a newer one is published", async ({ expect }) => {
  const page = (path: string, body: string) => ({ path, contentType: "text/html; charset=utf-8", body })
  const files = [page("a.html", "<h1>First a</h1>"), page("b.html", "<h1>First b</h1>")]
  const { id } = await publish(origin, owner, files, { entry: null })
  const context = await chrome.newContext()
  const opened = await open(context, `/a/${id}`)
  await opened.page.frameLocator("iframe").getByRole("heading", { name: "First a" }).waitFor()
  await revise(origin, owner, id, [page("a.html", "<h1>Second a</h1>")])
  await opened.page.getByRole("button", { name: "b.html" }).click()
  await opened.page.frameLocator("iframe").getByRole("heading", { name: "First b" }).waitFor()
  await opened.page.reload()
  await opened.page.frameLocator("iframe").getByRole("heading", { name: "Second a" }).waitFor()
  expect(opened.problems).toEqual([])
  await context.close()
})

it.concurrent("lets the owner find, filter and delete artifacts", async ({ expect }) => {
  const chart = [{ path: "index.html", contentType: "text/html; charset=utf-8", body: "<h1>Revenue</h1>" }]
  const details = { tags: ["ui-chart"], source: { repository: "me/finance" } }
  const kept = await publish(origin, owner, chart, { title: "Revenue by month", ...details })
  await publish(origin, owner, chart, { title: "Old revenue draft", ...details })
  const context = await signedInContext()
  const { page, problems } = await open(context, "/?search=revenue")
  await page.getByText("Revenue by month").waitFor()
  await page.getByRole("link", { name: "ui-chart" }).first().click()
  await page.getByRole("link", { name: "Remove filter: Tag ui-chart" }).waitFor()
  expect(new URL(page.url()).searchParams.get("tag")).toBe("ui-chart")
  expect(await page.getByLabel("Filters").locator("[aria-current]").count()).toBe(0)
  await expect.poll(() => page.getByRole("listitem").filter({ hasText: "Delete" }).count()).toBe(2)
  await shoot(page, "list")

  await page.getByRole("button", { name: "Delete Old revenue draft" }).click()
  await shoot(page, "delete")
  await page.getByRole("button", { name: "Delete for good" }).click()
  await page.getByRole("link", { name: "Old revenue draft" }).waitFor({ state: "detached" })
  await page.getByLabel("Search titles").fill("nothing like this")
  await page.getByText("Nothing matches these filters").waitFor()
  await page.getByLabel("Search titles").fill("")
  await page.getByRole("link", { name: "Revenue by month" }).click()
  await page.frameLocator("iframe").getByRole("heading", { name: "Revenue" }).waitFor()
  expect(page.url()).toBe(`${origin}/a/${kept.id}`)
  await shoot(page, "artifact")
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("lets the owner sort out artifacts that were published without a repository", async ({ expect }) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  const tags = [["sort-old"], ["sort-old", "sort-some"], [], []]
  for (const [index, own] of tags.entries()) {
    await publish(origin, owner, file, { title: `Sorting ${index}`, tags: own })
  }
  await publish(origin, owner, file, { title: "Sorting done", source: { repository: "me/sorted" } })
  const context = await signedInContext()
  const { page, problems } = await open(context, "/?search=sorting")
  await page.getByRole("link", { name: "me/sorted 1" }).waitFor()
  await page.getByRole("link", { name: "No repository 4" }).click()
  await page.getByRole("link", { name: "Sorting done" }).waitFor({ state: "detached" })

  // The latest is first, so this range is everything but Sorting 3.
  await page.getByRole("checkbox", { name: "Select Sorting 2" }).click()
  await page.getByRole("checkbox", { name: "Select Sorting 0" }).click({ modifiers: ["Shift"] })
  await page.getByText("3 selected").first().waitFor()
  await page.getByRole("button", { name: "Edit" }).click()
  await page.getByText("2 of 3").waitFor()
  await shoot(page, "edit")
  await page.getByLabel("Repository", { exact: true }).fill("https://github.com/me/sorted.git")
  await page.getByRole("button", { name: "Remove sort-old" }).click()
  await page.getByRole("button", { name: "Add sort-some to all" }).click()
  const tag = page.getByRole("textbox", { name: "Tags" })
  await tag.fill("ünfit")
  await tag.press("Enter")
  await page.getByRole("alert").waitFor()
  await tag.fill("Sort New")
  await page.getByRole("button", { name: "Save" }).click()

  // They have a repository now, so they leave this list, and the selection ends.
  await page.getByRole("link", { name: "me/sorted 4" }).click()
  await expect.poll(() => page.getByRole("link", { name: /^Sorting/ }).count()).toBe(4)
  const { artifacts } = await rpc(origin, owner, (client) =>
    client.ListArtifacts({ filter: { search: "sorting" }, cursor: null }),
  )
  const details = Object.fromEntries(artifacts.map((each) => [each.title, [each.source.repository, ...each.tags]]))
  const sorted = ["me/sorted", "sort-new", "sort-some"]
  expect(details).toEqual({
    "Sorting 0": sorted,
    "Sorting 1": sorted,
    "Sorting 2": sorted,
    "Sorting 3": [undefined],
    "Sorting done": ["me/sorted"],
  })
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("keeps a recorded repository exactly as it is, even one that looks like an address", async ({
  expect,
}) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  const source = { repository: "me/odd.git", branch: "main" }
  await publish(origin, owner, file, { title: "Oddly named", source })
  await publish(origin, owner, file, { title: "Oddly missing" })
  const context = await signedInContext()
  const { page } = await open(context, "/?search=oddly")
  await page.getByRole("checkbox", { name: "Select Oddly named" }).click()
  await page.getByRole("button", { name: "Edit" }).click()
  await page.getByRole("textbox", { name: "Tags" }).fill("odd-tag")
  await page.getByRole("button", { name: "Save" }).click()
  await page.getByRole("dialog").waitFor({ state: "detached" })

  await page.getByRole("checkbox", { name: "Select Oddly missing" }).click()
  await page.getByRole("button", { name: "Edit" }).click()
  await page.getByLabel("Repository", { exact: true }).fill("odd")
  await page.getByRole("button", { name: "me/odd.git" }).click()
  await page.getByRole("button", { name: "Save" }).click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  const { artifacts } = await rpc(origin, owner, (client) =>
    client.ListArtifacts({ filter: { search: "oddly" }, cursor: null }),
  )
  expect(artifacts).toMatchObject([
    { title: "Oddly missing", source: { repository: "me/odd.git" } },
    { title: "Oddly named", source, tags: ["odd-tag"] },
  ])
  await context.close()
})

// Runs on its own, because `sql` locks the database for a moment, and requests of other tests would fail then.
it("deletes a selection, and offers to try again when only some could be deleted", async ({ expect }) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  const doomed = await publish(origin, owner, file, { title: "Selected one" })
  const stuck = await publish(origin, owner, file, { title: "Selected two" })
  const kept = await publish(origin, owner, file, { title: "Selected not" })
  // The database refuses this one, which breaks the call inside the server.
  await sql(
    `CREATE TRIGGER stuck BEFORE DELETE ON artifact WHEN old.id = '${stuck.id}' BEGIN SELECT RAISE(ABORT, 'stuck'); END`,
  )
  const context = await signedInContext()
  const { page, problems } = await open(context, "/?search=selected")
  await page.getByRole("checkbox", { name: "Select all" }).click()
  await page.getByText("3 selected").first().waitFor()
  await page.getByRole("checkbox", { name: "Select Selected not" }).click()
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await page.getByRole("heading", { name: "Delete 2 artifacts?" }).waitFor()

  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route("**/api/rpc/", async (route) => {
    const request = route.request().postData() ?? ""
    if (!request.includes("DeleteArtifact") || !request.includes(doomed.id)) return route.continue()
    await held
    return route.continue()
  })
  const refusal = page.waitForResponse((response) => response.request().postData()?.includes(stuck.id) === true)
  await page.getByRole("button", { name: "Delete for good" }).click()
  // The other call is still waiting when this one breaks, and must not break with it.
  await (await refusal).finished()
  // Leaving now would look like keeping them, although they are being deleted.
  await expect.poll(() => page.getByRole("button", { name: "Keep them" }).isDisabled()).toBe(true)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await page.getByRole("heading", { name: "Delete 2 artifacts?" }).waitFor()
  answer()
  await page.getByText("This artifact could not be deleted").waitFor()
  const status = async (id: string) => (await fetch(`${origin}/c/${id}/`)).status
  expect([await status(doomed.id), await status(stuck.id)]).toEqual([404, 200])
  await sql("DROP TRIGGER stuck")
  await page.getByRole("button", { name: "Delete for good" }).click()
  await page.getByRole("link", { name: "Selected two" }).waitFor({ state: "detached" })
  expect([await status(stuck.id), await status(kept.id)]).toEqual([404, 200])
  // The button that opened the dialog is gone, and a keyboard has to go on from somewhere.
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Select all")
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("keeps the list and the selection while Artiflow cannot be reached", async ({ expect }) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  await publish(origin, owner, file, { title: "Offline one" })
  await publish(origin, owner, file, { title: "Offline two" })
  const context = await signedInContext()
  const { page } = await open(context, "/?search=offline")
  await page.getByRole("checkbox", { name: "Select all" }).click()
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await context.setOffline(true)
  await page.getByRole("button", { name: "Delete for good" }).click()
  await page.getByText("These artifacts could not be deleted").waitFor()
  await page.getByRole("button", { name: "Keep them" }).click()
  await expect.poll(() => page.getByRole("link", { name: /^Offline/ }).count()).toBe(2)
  await page.getByText("2 selected").first().waitFor()
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Delete")
  await context.close()
})

it.concurrent("shows what is stored, and removes one revision, all earlier ones, or the artifact", async ({
  expect,
}) => {
  const file = (size: number) => [{ path: "a.txt", contentType: "text/plain", body: "a".repeat(size) }]
  const details = { tags: ["stored"], source: { repository: "me/stored" } }
  const large = await publish(origin, owner, file(1000), { title: "Stored large", ...details })
  for (const size of [2000, 3000, 4000]) await revise(origin, owner, large.id, file(size))
  const small = await publish(origin, owner, file(5000), { title: "Stored small", ...details })
  await publish(origin, owner, file(100), { title: "Stored elsewhere" })
  const context = await signedInContext()
  const { page, problems } = await open(context, "/storage")
  await page.getByLabel("Repository").selectOption("me/stored")
  await page.getByText("2 artifacts, 15 kB").waitFor()
  expect(new URL(page.url()).searchParams.get("repository")).toBe("me/stored")
  const rows = page.getByRole("list", { name: "Artifacts" }).getByRole("button", { name: /^Stored/ })
  expect(await rows.allTextContents()).toEqual(["Stored large", "Stored small"])
  await shoot(page, "storage")

  await page.getByRole("button", { name: "Stored large" }).click()
  const revisions = page.getByRole("list", { name: "Revisions of Stored large" })
  // The latest one stays, because the artifact link shows it.
  await expect.poll(() => revisions.getByRole("button").count()).toBe(3)
  expect(await revisions.getByRole("button", { name: "Remove revision 4" }).count()).toBe(0)
  const opening = context.waitForEvent("page")
  await page.getByRole("link", { name: "Open artifact" }).click()
  const opened = await opening
  await opened.getByRole("heading", { name: "Stored large" }).waitFor()
  expect(opened.url()).toBe(`${origin}/a/${large.id}`)
  await opened.close()
  await revisions.getByRole("button", { name: "Remove revision 2" }).click()
  await page.getByRole("heading", { name: "Remove revision 2 of “Stored large”?" }).waitFor()
  await page.getByText("This frees 2.0 kB.").waitFor()
  await shoot(page, "remove-revision")
  await page.getByRole("button", { name: "Remove for good" }).click()
  await page.getByText("Removed 1 revision and freed 2.0 kB.").waitFor()
  await page.getByText("2 artifacts, 13 kB").waitFor()
  await page.getByText("1 revision removed.").waitFor()
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Select all")

  const status = async (path: string) => (await fetch(`${origin}${path}`)).status
  expect(await status(`/c/${large.id}@2/`)).toBe(410)
  await page.getByRole("checkbox", { name: "Select all" }).click()
  await page.getByRole("button", { name: "Remove earlier revisions 4.0 kB" }).click()
  await page.getByRole("heading", { name: "Remove 2 earlier revisions of “Stored large”?" }).waitFor()
  await page.getByRole("button", { name: "Remove for good" }).click()
  await page.getByText("2 artifacts, 9.0 kB").waitFor()
  expect([await status(`/c/${large.id}@1/`), await status(`/c/${large.id}/`)]).toEqual([410, 200])

  await page.getByRole("checkbox", { name: "Select Stored small" }).click()
  await page.getByRole("button", { name: "Delete 5.0 kB" }).click()
  await page.getByText("This frees 5.0 kB.").waitFor()
  await page.getByRole("button", { name: "Delete for good" }).click()
  await page.getByText("1 artifact, 4.0 kB").waitFor()
  expect(await status(`/c/${small.id}/`)).toBe(404)
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("reads the filters of the storage page as text, and ignores what cannot be one", async ({ expect }) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  await publish(origin, owner, file, { title: "Year tagged", tags: ["2027"] })
  const context = await signedInContext()
  const { page, problems } = await open(context, "/storage?tag=2027&olderThan=soon")
  await page.getByRole("button", { name: "Year tagged" }).waitFor()
  await page.getByText("1 artifact, 1 B").waitFor()
  expect(await page.getByLabel("Last published").inputValue()).toBe("")
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("shows the details of a day and of a size bar, by pointer and by keyboard", async ({ expect }) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  await publish(origin, owner, file, { title: "Charted with quite a long title that fills the box", tags: ["charted"] })
  const context = await signedInContext()
  const { page, problems } = await open(context, "/storage?tag=charted")
  await page.setViewportSize({ width: 390, height: 844 })
  const chart = page.getByRole("img", { name: /^Space used/ })
  const details = page.getByRole("region", { name: "Space used" }).getByText(/ used, /)
  const box = await chart.boundingBox()
  if (box === null) throw new Error("The chart is not visible")
  for (const share of [0.15, 0.3, 0.5, 0.55, 0.7, 1]) {
    await page.mouse.move(box.x + box.width * share - 1, box.y + 100)
    const shown = await details.locator("..").boundingBox()
    expect(shown?.x).toBeGreaterThanOrEqual(0)
    expect((shown?.x ?? 0) + (shown?.width ?? 0)).toBeLessThanOrEqual(390)
  }
  await page.mouse.move(0, 0)
  await details.waitFor({ state: "detached" })

  const day = page.getByRole("slider", { name: "Day" })
  await day.focus()
  await details.waitFor()
  expect(await day.getAttribute("aria-valuetext")).toMatch(/ used, .* earlier revisions, published /)
  const today = await day.getAttribute("aria-valuetext")
  await page.keyboard.press("ArrowLeft")
  await expect.poll(() => day.getAttribute("aria-valuetext")).not.toBe(today)
  await day.blur()
  await details.waitFor({ state: "detached" })

  await page.setViewportSize({ width: 1200, height: 800 })
  const row = page.getByRole("list", { name: "Artifacts" }).getByRole("listitem")
  await row.scrollIntoViewIfNeeded()
  const tooltip = await row.locator(".bg-latest").evaluate((bar) => {
    const { left, top, height } = bar.getBoundingClientRect()
    return document
      .elementFromPoint(left, top + height / 2)
      ?.closest("[title]")
      ?.getAttribute("title")
  })
  expect(tooltip).toBe("Latest revision 1 B, earlier revisions 0 B")
  expect(problems).toEqual([])
  await context.close()
})

it.concurrent("leads from a removed revision to the latest one, also for someone who has it open", async ({
  expect,
}) => {
  const html = (path: string, body: string) => ({ path, contentType: "text/html; charset=utf-8", body })
  const image = { path: "b.svg", contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }
  const data = { path: "d.bin", contentType: "application/octet-stream", body: "01" }
  const files = [html("a.html", "<h1>First a</h1>"), image, html("c.html", "<h1>First c</h1>"), data]
  const { id, revision } = await publish(origin, owner, files, { entry: null, title: "Removed while read" })
  const context = await chrome.newContext()
  const { page } = await open(context, `/a/${id}`)
  const frame = page.frameLocator("iframe")
  await frame.getByRole("heading", { name: "First a" }).waitFor()
  await revise(origin, owner, id, [html("a.html", "<h1>Second a</h1>")])
  await rpc(origin, owner, (client) => client.RemoveRevisions({ id, revisions: [revision] }))

  await page.getByRole("button", { name: "c.html" }).click()
  await frame.getByRole("heading", { name: "This revision was removed" }).waitFor()
  await shoot(page, "removed-in-frame")
  const opening = context.waitForEvent("page")
  await frame.getByRole("link", { name: "Open the latest revision" }).click()
  await (await opening).frameLocator("iframe").getByRole("heading", { name: "Second a" }).waitFor()

  await page.getByRole("button", { name: "d.bin" }).click()
  await page.getByRole("link", { name: "Download d.bin" }).click()
  await page.getByRole("heading", { name: "This file could not be loaded" }).waitFor()
  await page.getByRole("button", { name: "b.svg" }).click()
  await page.getByRole("heading", { name: "This file could not be loaded" }).waitFor()
  // It can also be a format that the browser does not know, which is still worth having.
  await page.getByRole("link", { name: "Download b.svg" }).waitFor()
  await page.getByRole("button", { name: "Reload the page" }).click()
  await frame.getByRole("heading", { name: "Second a" }).waitFor()

  await page.goto(`${origin}/c/${id}@1/a.html`)
  await shoot(page, "removed")
  await page.getByRole("link", { name: "Open the latest revision" }).click()
  await frame.getByRole("heading", { name: "Second a" }).waitFor()
  expect(context.pages().length).toBe(2)
  await context.close()
})

it.concurrent("lets the header link clear a search, and stops offering older artifacts at the end", async ({
  expect,
}) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  await Promise.all(Array.from({ length: 51 }, (_, n) => publish(origin, owner, file, { title: `Paged ${n}` })))
  const context = await signedInContext()
  const { page } = await open(context, "/?search=paged")
  const rows = page.getByRole("link", { name: /^Paged/ })
  await expect.poll(() => rows.count()).toBe(50)
  await page.getByRole("button", { name: "Show older artifacts" }).click()
  await expect.poll(() => rows.count()).toBe(51)

  // An edit far down the list must not send the owner back to its first page.
  await page
    .getByRole("checkbox", { name: /^Select Paged/ })
    .last()
    .click()
  await page.getByRole("button", { name: "Edit" }).click()
  await page.getByRole("textbox", { name: "Tags" }).fill("paged-last")
  await page.getByRole("button", { name: "Save" }).click()
  await page.getByRole("listitem").filter({ hasText: "Delete" }).getByRole("link", { name: "paged-last" }).waitFor()
  expect(await rows.count()).toBe(51)
  expect(await page.getByRole("button", { name: "Show older artifacts" }).count()).toBe(0)

  await page.getByRole("link", { name: "Artifacts", exact: true }).click()
  await expect.poll(() => page.getByLabel("Search titles").inputValue()).toBe("")
  await page.waitForTimeout(500)
  expect(new URL(page.url()).search).toBe("")
  await context.close()
})

it.concurrent("approves a CLI after sign-in, and cancels its token", async ({ expect }) => {
  const code = await requestDeviceCode(origin, "studio mac")
  await connectCli(origin, owner, "old laptop")
  const context = await chrome.newContext({ viewport: { width: 390, height: 780 }, colorScheme: "dark" })
  const { page, problems } = await open(context, `/connect?user_code=${code.user_code}`)
  await shoot(page, "sign-in")
  await page.getByLabel("Owner secret").fill("not the right secret")
  await page.getByRole("button", { name: "Sign in" }).click()
  await page.getByText("That is not the owner secret.").waitFor()
  await page.getByLabel("Owner secret").fill(OWNER_SECRET)
  await page.getByRole("button", { name: "Sign in" }).click()
  await page.getByText("studio mac").waitFor()
  await shoot(page, "connect")
  await page.getByRole("button", { name: "Approve" }).click()
  await page.getByText("The CLI is connected").waitFor()

  await page.getByRole("link", { name: "CLI tokens" }).click()
  await page.getByRole("button", { name: "Cancel token of old laptop" }).click()
  await page.getByRole("button", { name: "Cancel token", exact: true }).click()
  await page.getByText("old laptop", { exact: true }).waitFor({ state: "detached" })
  await shoot(page, "tokens")
  await page.getByRole("button", { name: "Sign out" }).click()
  await page.getByLabel("Owner secret").waitFor()
  // The refused sign-in is the one failed request this journey makes on purpose.
  expect(problems.filter((problem) => !problem.includes("401"))).toEqual([])
  await context.close()
})

it.concurrent("reads filters and codes in the address as text, even when they look like numbers", async ({
  expect,
}) => {
  const files = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  await publish(origin, owner, files, { title: "Numeric tag", tags: ["1e3", "1984"] })
  const context = await signedInContext()
  const { page } = await open(context, "/?tag=1e3")
  await page.getByRole("link", { name: "Numeric tag" }).waitFor()
  await page.goto(`${origin}/?tag=1984`)
  await page.getByRole("link", { name: "Numeric tag" }).waitFor()
  await page.goto(`${origin}/connect?user_code=23E45678`)
  await page.getByText("This CLI cannot be connected").waitFor()
  expect(new URL(page.url()).searchParams.get("user_code")).toBe("23E45678")
  await context.close()
})

it.concurrent("keeps relative dates true while the page stays open", async ({ expect }) => {
  const file = [{ path: "a.txt", contentType: "text/plain", body: "a" }]
  await publish(origin, owner, file, { title: "Left open" })
  const context = await signedInContext()
  await context.clock.install()
  const { page } = await open(context, "/?search=left+open")
  const date = page.getByRole("listitem").filter({ hasText: "Left open" }).locator("time")
  await date.getByText("now").waitFor()
  await context.clock.fastForward("02:01:00")
  await expect.poll(() => date.textContent()).toBe("2 hr. ago")
  await context.close()
})

it.concurrent("fits a long filter on a phone, and shows a complete command to connect a CLI", async ({ expect }) => {
  const context = await signedInContext()
  const { page } = await open(context, `/?branch=${"long-branch-name-".repeat(8)}`)
  await page.setViewportSize({ width: 390, height: 780 })
  const chip = page.getByRole("link", { name: /^Remove filter: Branch/ })
  await chip.waitFor()
  expect(await chip.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(false)
  await shoot(page, "long-filter")

  await page.getByRole("link", { name: "Connect a CLI" }).click()
  await page.getByText(`artiflow auth login ${origin}`, { exact: true }).waitFor()
  await shoot(page, "enter-code")
  await context.close()
})

it.concurrent("shows a folder without an entry as a list of files", async ({ expect }) => {
  const artifact = await publish(
    origin,
    owner,
    [
      { path: "notes.txt", contentType: "text/plain; charset=utf-8", body: "some notes" },
      { path: "data.bin", contentType: "application/octet-stream", body: "01" },
    ],
    { entry: null, title: "Loose files" },
  )
  const context = await chrome.newContext()
  const { page, problems } = await open(context, `/a/${artifact.id}`)
  await page.frameLocator("iframe").getByText("some notes").waitFor()
  expect(await page.getByRole("link", { name: "Open alone" }).count()).toBe(0)
  await page.getByRole("button", { name: /data.bin/ }).click()
  await page.getByRole("link", { name: /Download data.bin/ }).waitFor()
  await shoot(page, "files")
  await page.goto(`${origin}/a/${"0".repeat(24)}`)
  await page.getByText("There is no artifact here").waitFor()
  expect(problems).toEqual([])
  await context.close()
})
