---
name: artiflow
description: Use when the user asks to publish or share something you made and get a link to it, asks to change or delete an artifact that is already published, or mentions Artiflow.
compatibility: Requires Node.js 22.19 or later, network access, and the address of an Artiflow server.
---

# Artiflow

Artiflow turns a file or a folder into an **artifact**: a page with a link that anyone can open. The user is the **owner** of the server it runs on. `artiflow <command> --help` describes every option.

The owner decides what gets a link. Publish, revise, or delete when the owner asks for it. When a link would only be useful, offer it and wait for the answer.

## 1. Connect

Run `artiflow --version`, then `artiflow auth status`. The step is done when the version is 0.5.0 or later and the status says `Connected to <address>`. Otherwise:

- **The CLI is missing or older.** Ask the owner whether you may run `npm install --global artiflow@latest`.
- **The CLI is not connected.** Get the address of their Artiflow from the owner. Run `artiflow auth login <address>` in the background, so that you can read its output while it waits. It opens the owner's browser and prints a page and a code. Give both to the owner, and ask them to approve the CLI if the page shows the same code. The command ends by itself once they do, and the code expires after 10 minutes. Signing in and approving are the owner's part: never do either yourself, and never ask for the owner secret.
- **The server cannot be reached.** Your sandbox may block the network. Ask the owner for access before you try to log in.
- **The CLI and the server do not fit together.** The message names the side to update. Ask before you update the CLI. Only the owner can update the server.

## 2. Prepare the files

When the owner names a file in one of these forms, publish it as it is. Otherwise, choose one:

- **HTML** for anything to read or use, such as a report, a plan, or a chart. Turn Markdown, CSV, and JSON into HTML first, because Artiflow offers them only as a download.
- **An image, a video, a sound, a PDF, or a `.txt` file** as a single file.
- **A folder** when a page needs its own files. It opens `index.html`, or the file that you name with `--entry`. Publish the build output, not the source code.

HTML runs in a sandbox:

- Cookies, `localStorage`, and other browser storage throw an error. Keep state in memory.
- Scripts, styles, and data can come from the internet or from the artifact's own files.
- Addresses of the artifact's own files must be relative, such as `assets/app.js`. An address that starts with `/` points outside the artifact.

Give an HTML page a `<title>`, which becomes the title of the artifact.

**Look for secrets in every file you are about to publish**: passwords, tokens, keys, internal addresses, and personal data. Include HTML comments and data that is embedded in scripts and source maps. In a folder, the CLI skips hidden files, `node_modules`, and symbolic links, and nothing else. The names of files and folders are public too, and a folder without a page to open gets its own name as the title. When you find something, show the owner where it is and wait for a decision. When it is only in the material that you worked from, leave it out and tell the owner.

## 3. Publish

Publish from the folder of the project that the artifact is about, even when its files are somewhere else. The CLI records the repository and the branch of the folder it runs in, and the owner finds the artifact by them later. From a scratch folder, that record is lost.

For a new artifact:

```sh
cd <project folder> && artiflow publish <full path> --json
```

When the artifact belongs to no project, add `--no-source`, because the name of a scratch folder helps nobody. Only the owner sees the repository, the branch, and the name of the folder.

To change an artifact that is already published, publish a **revision** to its link or id. The link stays the same and shows the new content:

```sh
artiflow publish <path> --artifact <link> --json
```

Publish a revision when the owner asks to change what a link shows, including a link from earlier in this conversation. When they ask only for a change to the source or a draft, make it, and offer to publish the revision. Publish a new artifact for anything else. To find an older artifact, run `artiflow list --search <text> --json`, which searches titles. Ask the owner for the link unless exactly one fits.

A revision replaces all files, so publish the complete folder again, with the same `--entry` if it had one. It keeps the title and the tags. Add `--title` only to rename the artifact. Anyone who has the link can still open the earlier revisions until the owner removes them, so tell the owner when a correction matters for that reason.

## 4. Report the link

Give the owner `url` from the JSON output. It opens the artifact with its title and date. Add `contentUrl` when the owner wants to embed the artifact, because it shows the content alone. It is `null` for a folder that has no page to open.

The first time that you publish for the owner in a conversation, say that anyone who has the link can open it. If the address is `localhost` or on a private network, say instead who can reach it.

## When something leaked

**A revision alone cannot hide a leak**, because every earlier revision stays available to anyone who has the link until the owner removes it. As soon as you notice that a published artifact contains a secret or private data:

1. Tell the owner what leaked and in which artifact. Recommend that they replace a leaked password, token, or key, because someone may have copied it.
2. Offer the owner two ways to take it back:
   - **Keep the link.** Publish the corrected files as a revision. Then ask the owner to open `/storage` at the address of their Artiflow, choose the artifact, and remove every earlier revision that contains the leak. Only the owner can do this, in a browser. Say that the leak stays open until then.
   - **Delete the artifact**, with the steps below. This stops the leak at once, but also the link. Publish the corrected files as a new artifact if the owner still wants one.

If the address has no Storage page, the server is older than this skill. Then only deleting the artifact helps.

## Delete an artifact

Deletion is permanent. It removes every revision, and all links stop working.

1. Run `artiflow delete <link> < /dev/null`. It deletes nothing, names the artifact, and exits with an error.
2. Tell the owner that exact title and the link, and ask whether to delete it. When another artifact has the same title, add the dates of both.
3. After a clear yes, run `artiflow delete <link> --yes`.
