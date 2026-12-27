# Verify Artiflow

Drive Artiflow the way its owner and their visitors do, and capture evidence that a behavior works. Artiflow has two surfaces that share one server: the web interface and the `artiflow` CLI. One script, `scripts/verify`, launches a disposable copy and drives both. The recipes for each feature live in the [feature map](features/README.md).

Run Doctor before the first drive, and again after anything surprising.

You need Bun, Node.js 22.19 or later, Google Chrome, and `tmux` for the commands that ask a question or wait for approval. You do not need a Cloudflare account, and nothing here talks to a deployed Artiflow.

## Launch

Choose a run id of lowercase letters, digits and dashes. Start every shell call with these two lines, because each command finds its instance through the run id:

```sh
cd "$(git rev-parse --show-toplevel)"
v() { docs/agents/verification/scripts/verify my-run "$@"; }
```

```sh
bun install
v launch
```

Shell variables such as `ID`, `CODE` and `TOKEN` do not survive a shell call either. Run commands that share a variable in one call, or set it again.

Launch takes 10 to 40 seconds, depending on how busy the computer is. It builds the interface and the CLI, applies the database migrations to empty storage, starts `wrangler dev` on a free port, and opens a headless Chrome. It then signs the owner in, connects a CLI named `seed laptop`, and publishes the [seed artifacts](features/README.md#seed-artifacts).

Ready when: it prints `Ready at http://localhost:<port>` and exits with 0. The seed artifacts were published by then, so sign-in, the database and the file storage all work.

When it fails, it stops what it started and names the folder with the logs.

Launch records the group of each process it starts in `test-results/verification/<run-id>/.state/<name>.pid`. Runs with different ids do not share a port, storage, browser or CLI connection, so they can work side by side. They also leave `apps/web/.dev.vars`, `apps/web/.wrangler/state`, `apps/web/dist` and `~/.artiflow` alone.

## Doctor

```sh
v doctor
```

Healthy when: every line starts with `ok` and the exit code is 0. The lines cover the server and browser processes, whether the build still matches the source, whether the server on the port is this run's own, and whether the CLI token and the owner's session still work.

After you edit anything in `apps` or `packages`, Doctor reports that the build does not match. Run `v cleanup`, then `v launch`. The same run id is fine: launch first moves the evidence that is there to `earlier-<number>/`.

## Drive

**The CLI.** `v cli <args>` runs the built CLI as the connected `seed laptop`, inside a folder that holds the seed files. Launch prints that folder. Give other files as absolute paths.

```sh
v cli publish budget-v1.html --tag draft
v cli --computer other auth status     # a second computer, with a connection of its own
v ci "$TOKEN" list                     # only ARTIFLOW_URL and ARTIFLOW_TOKEN, as in CI
```

**A CLI that asks or waits.** `v cli` gives the CLI no input, so it never asks. `v terminal` runs it in a real terminal:

```sh
v terminal start delete "$(v id Budget)"
v terminal wait 'y/N'
v terminal keys n
v terminal wait '\[exit'               # shows the last screen and the exit code
```

**The browser.** `v browser <command>` acts on one tab that stays open between commands. Find elements by ARIA role and exact name:

```sh
v browser open /
v browser click link "Weekly report"
v browser --frame wait text "chart ready"      # inside the frame that shows the artifact
v browser --visitor open "/a/$(v id Budget)"   # someone who never signed in
v browser --shift click checkbox "Select Budget"   # holds Shift, to select a range
v browser snapshot                             # the page as an accessibility tree
v browser help                                 # every command
```

A command that finds nothing fails after 8 seconds and exits with 1. Take a snapshot to see the names on the page.

**HTTP.** `v http <path>` prints the status, the headers and the body of a response, for content links.

## Evidence

Proof for a run lands in `test-results/verification/<run-id>/`, which git ignores.

- `transcript.txt` starts with the commit and the build that was launched. It records every `cli`, `ci`, `terminal`, `browser`, `http` and `doctor` command with its output and exit code.
- `v browser shot <name>` adds `<name>.png` and `<name>.aria.txt`.
- `server.log` holds each request that the server answered.

What counts as proof:

- Drive the real user path: the page, command or link that a user reaches.
- Capture the action and the resulting state, not only the final screen.
- Confirm a change through a second view. After a delete in the browser, `v cli list` and `v http` on the content link must agree.
- Finish browser work with `v browser problems`, which prints the script and console errors since the launch.
- The server runs locally in `workerd` with local D1 and R2. That proves behavior, but not a deployment.

## Cleanup

```sh
v cleanup
```

It exits with 0 when everything is stopped. It stops the recorded process groups and the terminal, and removes `.state` with the storage, the CLI connections and the seed files. It is safe to repeat, and to run after a failed launch. Evidence stays at its named location.

## Helpers

The harness lives in `docs/agents/verification/scripts/`. After changing it, `bun run lint` and `bun run format:check` stay green.

- `verify`: launches, checks, drives and cleans up a run. Run `docs/agents/verification/scripts/verify <run-id> <command>`, or without arguments to list the commands.
- `browser.mjs`: keeps Chrome open for `verify`, through the `playwright-core` of `apps/web`. Run it only through `verify`.

Launch and Doctor use `v browser session` and `v browser approve`, which go around the interface. They prove nothing about signing in or connecting a CLI, so use the recipes for those.
