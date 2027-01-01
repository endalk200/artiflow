#!/usr/bin/env node
// Keeps one Chrome open for a verification run, and drives it one shell command at a time. Run it through ./verify.
import { randomUUID } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { join } from "node:path"

const HELP = `Usage: verify <run-id> browser [options] <command>

  open <path>                 Open a path of this Artiflow, or a full address
  click <role> <name>         Click an element
  fill <role> <name> <value>  Replace the text of a field
  choose <role> <name> <option>  Choose an option of a drop-down list
  press <key>                 Press a key, such as Escape
  wait <role> <name>          Wait until an element is visible
  gone <role> <name>          Wait until the page has loaded and no such element is visible
  snapshot                    Print the page and its artifact frame as an accessibility tree
  shot <name>                 Save <name>.png and <name>.aria.txt as evidence
  clipboard                   Print what the page copied
  problems                    Print the script and console errors since the launch
  tabs | tab <number>         List the open tabs, or switch to one
  size <width> <height>       Change the size of the window
  scheme <light or dark>      Change the color scheme

<role> is an ARIA role, "label" or "text". <name> must match exactly, or be a /regular expression/.
Options go before the command:
--visitor        Use a second browser that never signed in
--frame          Look inside the frame that shows the artifact
--row <text>     Look only inside the list item that contains this text
--shift          Hold Shift during a click`

const TIMEOUT = 8000

// A misspelled role finds nothing, which "gone" would take for success.
const ROLES = new Set(
  `alert article banner button checkbox code combobox complementary contentinfo definition dialog document figure form
  group heading img link list listbox listitem main menu menuitem navigation option paragraph progressbar radio region
  row search searchbox status switch tab table tablist tabpanel term textbox time`.split(/\s+/),
)

const send = async (state, args) => {
  const { port, token } = JSON.parse(readFileSync(join(state, "browser.json"), "utf8"))
  const response = await fetch(`http://127.0.0.1:${port}`, {
    method: "POST",
    headers: { authorization: token },
    body: JSON.stringify(args),
  })
  const text = await response.text()
  if (response.ok) console.log(text)
  else {
    console.error(text)
    process.exitCode = 1
  }
}

const toName = (name) => {
  const pattern = /^\/(.+)\/$/.exec(name)?.[1]
  return pattern === undefined ? name : new RegExp(pattern)
}

const describe = async (page) => {
  const lines = [`url: ${page.url()}`, `title: ${await page.title()}`, await page.locator("body").ariaSnapshot()]
  if ((await page.locator("iframe").count()) > 0) {
    const frame = page.frameLocator("iframe").locator("body")
    lines.push("inside the artifact frame:", await frame.ariaSnapshot().catch((error) => String(error)))
  }
  return lines.join("\n")
}

const find = ({ page, frame, row }, [role, name]) => {
  if (role === undefined || name === undefined) throw new Error(HELP)
  let scope = frame ? page.frameLocator("iframe") : page
  if (row !== undefined) scope = scope.getByRole("listitem").filter({ hasText: row })
  const text = toName(name)
  if (role === "label") return scope.getByLabel(text, { exact: true })
  if (role === "text") return scope.getByText(text, { exact: true })
  if (!ROLES.has(role)) throw new Error(`"${role}" is not a role that this script knows`)
  return scope.getByRole(role, { name: text, exact: true })
}

const host = async (state, evidence, origin) => {
  // The web app owns this dependency, so it is found from there.
  const { chromium } = createRequire(new URL("../../../../apps/web/package.json", import.meta.url))("playwright-core")
  const chrome = await chromium.launch({ channel: "chrome", handleSIGTERM: false })
  process.on("SIGTERM", () => void chrome.close().finally(() => process.exit()))
  const problems = []

  const openProfile = async (name) => {
    const context = await chrome.newContext({ viewport: { width: 1200, height: 800 } })
    context.setDefaultTimeout(TIMEOUT)
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin })
    const profile = { context, page: undefined }
    context.on("page", (page) => {
      profile.page = page
      page.on("close", () => (profile.page = context.pages().at(-1)))
      page.on("pageerror", (error) => problems.push(`${name} ${page.url()}: ${error}`))
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`${name} ${page.url()}: ${message.text()}`)
      })
    })
    await context.newPage()
    return profile
  }
  const profiles = { owner: await openProfile("owner"), visitor: await openProfile("visitor") }

  const post = async (path, data) => {
    const response = await profiles.owner.context.request.post(`${origin}/api/auth${path}`, {
      headers: { origin },
      data,
    })
    if (!response.ok()) throw new Error(`${path} answered ${response.status()}: ${await response.text()}`)
  }

  const commands = {
    open: async ({ page }, [path = "/"]) => {
      await page.goto(new URL(path, origin).href)
      return page.url()
    },
    click: async (target, args) => {
      await find(target, args).click({ modifiers: target.shift ? ["Shift"] : [] })
      return `clicked ${args.join(" ")}`
    },
    fill: async (target, args) => {
      if (args[2] === undefined) throw new Error(HELP)
      await find(target, args).fill(args[2])
      return `filled ${args[0]} ${args[1]}`
    },
    choose: async (target, args) => {
      if (args[2] === undefined) throw new Error(HELP)
      await find(target, args).selectOption({ label: args[2] })
      return `chose ${args[2]} in ${args[1]}`
    },
    press: async ({ page }, [key]) => {
      await page.keyboard.press(key)
      return `pressed ${key}`
    },
    wait: async (target, args) => {
      await find(target, args).first().waitFor()
      return `visible: ${args.join(" ")}`
    },
    gone: async (target, args) => {
      const deadline = Date.now() + TIMEOUT
      // While a list loads, its placeholder hides every row, also the ones that come back.
      const wanted = find(target, args).filter({ visible: true })
      const loading = target.page.getByRole("status").filter({ hasText: "Loading…" })
      while ((await loading.count()) > 0 || (await wanted.count()) > 0) {
        if (Date.now() > deadline) throw new Error(`Still visible, or still loading: ${args.join(" ")}`)
        await target.page.waitForTimeout(100)
      }
      return `gone: ${args.join(" ")}`
    },
    snapshot: ({ page }) => describe(page),
    shot: async ({ page }, [name = ""]) => {
      if (!/^[\w-]+$/.test(name)) throw new Error("Give a name of letters, digits, _ and -")
      const path = join(evidence, name)
      await page.screenshot({ path: `${path}.png` })
      writeFileSync(`${path}.aria.txt`, `${await describe(page)}\n`)
      return `${path}.png\n${path}.aria.txt`
    },
    clipboard: ({ page }) => page.evaluate(() => navigator.clipboard.readText()),
    problems: () => (problems.length === 0 ? "none" : problems.join("\n")),
    tabs: ({ page, profile }) =>
      profile.context
        .pages()
        .map((each, index) => `${each === page ? "*" : " "} ${index} ${each.url()}`)
        .join("\n"),
    tab: async ({ profile }, [index]) => {
      const page = profile.context.pages()[Number(index)]
      if (page === undefined) throw new Error(`There is no tab ${index}`)
      await page.bringToFront()
      profile.page = page
      return page.url()
    },
    size: async ({ page }, [width, height]) => {
      await page.setViewportSize({ width: Number(width), height: Number(height) })
      return `${width} x ${height}`
    },
    scheme: async ({ page }, [colorScheme]) => {
      await page.emulateMedia({ colorScheme })
      return `${colorScheme}`
    },
    help: () => HELP,
    // The next two go around the interface. Only launch and doctor use them.
    session: async (_, [secret]) => {
      if (secret !== undefined) await post("/owner/sign-in", { secret })
      const response = await profiles.owner.context.request.get(`${origin}/api/auth/get-session`)
      if ((await response.json()) === null) throw new Error("The owner is signed out")
      return "signed in"
    },
    approve: async (_, [code]) => {
      // Opening the request ties the code to the owner, and approving requires that.
      await profiles.owner.context.request.get(`${origin}/api/auth/device?user_code=${code}`)
      await post("/device/approve", { userCode: code })
      return `approved ${code}`
    },
  }

  const run = async (input) => {
    const target = { frame: false, row: undefined, shift: false }
    let profile = profiles.owner
    let index = 0
    // Only before the command, so that a value such as "--frame" reaches a field unchanged.
    for (; input[index]?.startsWith("--"); index++) {
      if (input[index] === "--visitor") profile = profiles.visitor
      else if (input[index] === "--frame") target.frame = true
      else if (input[index] === "--row") target.row = input[++index]
      else if (input[index] === "--shift") target.shift = true
      else throw new Error(HELP)
    }
    const [name = "help", ...rest] = input.slice(index)
    if (!Object.hasOwn(commands, name)) throw new Error(HELP)
    return commands[name]({ ...target, profile, page: profile.page }, rest)
  }

  const token = randomUUID()
  const server = createServer(async (request, response) => {
    // Any web page can send requests to this port, so only the holder of the token may drive the browser.
    if (request.headers.authorization !== token) {
      response.writeHead(403).end()
      return
    }
    try {
      let body = ""
      for await (const chunk of request) body += chunk
      const answer = await run(JSON.parse(body))
      response.end(String(answer))
    } catch (error) {
      response.writeHead(400).end(error instanceof Error ? error.message : String(error))
    }
  })
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address()
    writeFileSync(join(state, "browser.json"), JSON.stringify({ port, token }), { mode: 0o600 })
  })
}

const [mode, ...rest] = process.argv.slice(2)
if (mode === "host") await host(...rest)
else await send(rest[0], rest.slice(1))
