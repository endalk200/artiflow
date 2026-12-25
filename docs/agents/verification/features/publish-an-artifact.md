# Publish an artifact

Publishing sends a file or a folder from the terminal to Artiflow and prints its links. Publishing to an existing artifact adds a revision, so that the links people already have show the new content.

## Sub-features

- `publish-file` publishes one file and prints an artifact link and a content link.
- `publish-folder` publishes a folder that opens its `index.html`, and names the files it left out.
- `publish-details` takes a title, tags and an entry, and can leave the source out.
- `publish-revision` replaces the content behind the same links, and keeps the title and tags.
- `publish-ci` publishes with a token from the environment.
- `publish-refusal` explains wrong input in one line and publishes nothing.

## How to get to it (user POV)

- Run `artiflow publish <file or folder>` in a terminal.
- Run `artiflow publish <file or folder> --artifact <id or link>` to publish a revision.
- Run either command in CI, with `ARTIFLOW_URL` and `ARTIFLOW_TOKEN` set.

## Driving it with verify

Preconditions:

- `v doctor` exits with 0.
- No artifact is titled `Plan`, `Plan B`, `Site` or `From CI`.

- **One file.** Publish a page with a title and a tag. Run `v cli publish budget-v1.html --title "Plan" --tag draft`. Exit code `0`, and stdout is exactly two lines: a link with `/a/<id>` and a link with `/c/<id>/`.
- **See it as the owner.** Open the list. Run `v browser open /` and `v browser --row Plan wait link draft`. The row shows the tag. Then run `v browser click link Plan` and `v browser --frame wait heading "Budget, first draft"`.
- **Revision.** Publish other content to the same artifact. Run `v cli publish budget-v2.html --artifact "$(v id Plan)" --json`. The JSON has `"revision": 2`, and the same `id`, `url` and title `Plan`, although the file has the title `Budget`.
- **See the revision.** Reload the same page. Run `v browser open "/a/$(v id Plan)"` and `v browser --frame wait heading "Budget, second draft"`.
- **Rename and tag.** Publish a revision with a new title. Run `v cli publish budget-v2.html --artifact "$(v id Plan)" --title "Plan B" --tag final`, then `v cli list --search "Plan B"`. One artifact is listed, with the tags `draft` and `final`.
- **Folder.** Publish a folder. Run `v cli publish weekly-report --title "Site" --no-source --json`. Stderr names `.env` as skipped. Run `v http "/c/$(v id Site)/assets/app.js"` for a `200`, and `v http "/c/$(v id Site)/.env"` for a `404`.
- **No source.** Look at the details. Run `v cli list --search Site --json`. The `source` of the artifact is `{}`.
- **Other entry.** Open a folder with another file. Run `v cli publish raw-data --title "Notes" --entry notes.txt`, then `v http "/c/$(v id Notes)/"`. The body is `collected in March`.
- **CI.** Get a token with the CI recipe in [Connect a CLI](./connect-a-cli.md). Run `v ci "$TOKEN" publish budget-v1.html --title "From CI"`. Exit code `0`, and `v cli list --search "From CI"` lists it.
- **Refusals.** Run `v cli publish nothing.html`, `v cli publish weekly-report --entry nope.html` and `v cli publish budget-v1.html --artifact 000000000000000000000000`. Each exits with `1` and one line under `ERROR` that names the file or the artifact. `v cli list` shows nothing new.
- **Proof.** Capture the list with the published artifacts. Run `v browser open /`, `v browser wait link "Plan B"` and `v browser shot publish`.

## Gotchas

- A page's own `<title>` becomes the title when `--title` is missing. `budget-v1.html` and `budget-v2.html` both have the title `Budget`, so without `--title` they collide with the seed artifact and `v id Budget` fails.
- A revision keeps the entry only when the new files make the same choice. A folder that was published with `--entry` needs it again.
- An open artifact page keeps showing the revision it loaded. Open it again to see a new one.
- A revision moves the artifact to the top of the list.
- The notice about skipped files goes to stderr, so it never mixes with `--json`.
