# artiflow

## 0.5.2

This version adds a Storage page, which is part of the server. Deploy the server to get it, and confirm the database migration when Wrangler asks. A CLI and a server of version 0.5.0 or 0.5.1 still work with the ones of this version.

- See how much space all your artifacts and their revisions use on the new **Storage** page, how that grew over the last 90 days, and which artifacts use the most.
- Remove earlier revisions that you no longer need, one at a time or together. The artifact link keeps working. A removal cannot be undone.
- Take back a secret without losing the link: publish a corrected revision, and then remove the earlier one. Replace the secret as well, because someone may have copied it.
- Anyone who opens the link to a removed revision learns that it was removed, and can go on to the latest one.
- Get an explanation when a file no longer loads on an artifact page that was open for a while.
- Filter by a tag or branch that is a number, such as `2027`. Nothing matched before.
- The Artiflow Skill now tells coding agents about both ways to handle a leak. Install the skill again to get this: `npx skills add endalk200/artiflow --skill artiflow`.

To install or update the server, follow the [README](https://github.com/endalk200/artiflow/blob/v0.5.2/README.md).

## 0.5.1

This version is mostly about your list of artifacts, which is part of the server. Deploy the server to get it. A CLI and a server of version 0.5.0 still work with the ones of this version.

- See how many artifacts each repository and tag has, and how many have no repository. Choose one to filter the list.
- Select artifacts in the list, and hold Shift to select everything in between. Then set their repository, change their tags, or delete them together.
- Keep your place in a long list after you change or delete something.
- Go on with your work when the list cannot be loaded again. The page keeps what was there and says that it can be out of date.
- The Artiflow Skill now tells coding agents to publish from the folder of your project, so that Artiflow records the right repository. Install the skill again to get this: `npx skills add endalk200/artiflow --skill artiflow`.

To install or update the server, follow the [README](https://github.com/endalk200/artiflow/blob/v0.5.1/README.md).

## 0.5.0

Artiflow starts over in this version. You now host it yourself in your own Cloudflare account, and anyone who has the link to an artifact can open it. Nothing carries over from version 0.4.0 or earlier on npm: those versions do not work with the new server, and this version does not work with the old one. If you already host the new Artiflow from this repository, update it as the README describes. Your artifacts stay.

- Publish a file or a folder with `artiflow publish`, and get a link to its page. When it has a page or a file to open, you also get a link to the content alone.
- Publish a revision with `artiflow publish <path> --artifact <link>`, and keep the links that you already shared.
- Find artifacts with `artiflow list`, by title, tag, repository, branch, or folder. Remove one with `artiflow delete`.
- Connect with `artiflow auth login <address>` and approve the CLI in your browser. In CI, set `ARTIFLOW_URL` and `ARTIFLOW_TOKEN`.
- When the CLI and the server do not fit together, the CLI says which one to update.
- Install the Artiflow Skill to let a coding agent publish for you when you ask: `npx skills add endalk200/artiflow --skill artiflow`.

To install or update the server, follow the [README](https://github.com/endalk200/artiflow/blob/v0.5.0/README.md).

## 0.4.0

### Minor Changes

- a146179: Require GitHub-backed device authorization for remote CLI commands, add `artiflow auth login`, `status`, and `logout`, securely store credentials per Artiflow server, authenticate API requests with bearer sessions, and restrict published Artifact URLs to the owning user's authenticated browser session.

## 0.3.0

### Minor Changes

- 0da0637: Allow CLI telemetry to be enabled or disabled in the Artiflow config file and identify the bounded command in root span names.

## 0.2.1

### Patch Changes

- 33c28dc: Add OpenTelemetry traces and structured logs for CLI commands, with configurable OTLP/HTTP export, bounded shutdown, stable command attributes, and end-to-end trace propagation into Artiflow web requests.

## 0.2.0

### Minor Changes

- 9961537: Remove the `artiflow skill install` command and distribute the Artiflow Skill through the Skills CLI. Install it with `npx skills add https://github.com/endalk200/artiflow` instead.

## 0.1.0

### Minor Changes

- 44db7c9: Add Project linking, Artifact publication and revision management, Artifact browsing, and Artiflow Skill installation. Replace the former configuration commands with file- and environment-based server URL configuration.

## 0.0.1

### Patch Changes

- Add the initial Artiflow CLI with configuration management, version reporting,
  opt-in OTLP telemetry, and a bundled Node.js executable.
