<h1 align="center">
  <img src="assets/brand/readme/banner.svg" alt="Artiflow — Your agent’s work, one link away." width="750">
</h1>

<p align="center">
  <img src="assets/brand/readme/badge-screenshot.svg" alt="Screenshots">
  <img src="assets/brand/readme/badge-video.svg" alt="Videos">
  <img src="assets/brand/readme/badge-html.svg" alt="Interactive HTML">
</p>

Artiflow gives you and your coding agents a place to publish what you make. Publish a web page, a chart, an image, a video, or a whole folder with the CLI, and get a link that anyone can open in a browser.

```console
$ artiflow publish ./report --tag finance
https://artiflow.example.com/a/STAjsfv4nTAogDL36YoI3jAe
https://artiflow.example.com/c/STAjsfv4nTAogDL36YoI3jAe/
```

The first link opens a page with the title and date. The second link opens the artifact alone, so you can embed it in a document, a chat, or a pull request.

You host Artiflow yourself, in your own Cloudflare account. Each installation has one owner.

## Install Artiflow

You need [Bun](https://bun.com), Node.js 22.19 or later, and a Cloudflare account.

Artiflow stores files in R2, which you turn on once for your account. Open **Storage & databases** > **R2 Object Storage** in the [Cloudflare dashboard](https://dash.cloudflare.com) and activate it. Cloudflare asks for a payment card, even though the first 10 GB of storage each month is free. Above the [free amount](https://developers.cloudflare.com/r2/pricing/), Cloudflare charges that card.

1. Get the code of the latest release and its dependencies:

   ```sh
   git clone --branch v0.5.1 https://github.com/endalk200/artiflow.git
   cd artiflow
   bun install
   cd apps/web
   ```

2. Sign in to Cloudflare, then create the database and the file storage. Each time Wrangler offers to change the configuration file, decline. Artiflow finds both by name.

   ```sh
   bunx wrangler login
   bunx wrangler d1 create artiflow
   bunx wrangler r2 bucket create artiflow-files
   ```

3. Deploy Artiflow. When Wrangler asks to apply the database migrations, confirm. At the end, it prints the address of your Artiflow, which ends in `workers.dev`.

   ```sh
   bun run deploy
   ```

4. Choose an owner secret of at least 16 characters, and save it in your password manager. Wrangler asks you to type it.

   ```sh
   bunx wrangler secret put ARTIFLOW_OWNER_SECRET
   ```

5. Open the address and sign in with the owner secret. Signing in fails until you have done step 4.

## Update Artiflow

Update the server and the CLI together. Your artifacts and your owner secret stay. In the folder where you cloned Artiflow, run these commands. When Wrangler asks to apply the database migrations, confirm.

```sh
git fetch --tags
git checkout v0.5.1
bun install
(cd apps/web && bun run deploy)
npm install --global artiflow@latest
```

A CLI and a server of different versions often still work together. When they do not, the CLI says which one to update.

## Publish an artifact

Install the CLI, connect it to your Artiflow, and publish. The second command opens your browser, where you sign in and approve the CLI. Before you approve, check that the page and the terminal show the same code.

```sh
npm install --global artiflow
artiflow auth login https://artiflow.example.com
artiflow publish report.html
```

Run the last command in the folder of your project. Artiflow records its repository and branch, so that you can find the artifact by them later. The file itself can be anywhere.

A folder opens its `index.html`. To open a different file, add `--entry`. Inside a folder, the CLI skips hidden files, `node_modules`, and symbolic links. Run `artiflow --help` to see every command.

To correct an artifact that you have already shared, publish a revision. Both links that you shared then show the new content. If you published a folder with `--entry`, add the same `--entry` again. The title, tags, and source stay the same. To replace the title, add `--title`. To add a tag, add `--tag`.

```sh
artiflow publish report.html --artifact https://artiflow.example.com/a/STAjsfv4nTAogDL36YoI3jAe
```

To tidy up, open your Artiflow. The list shows how many artifacts each repository and tag has. Select some artifacts to set their repository, change their tags, or delete them together. Hold Shift to select everything in between.

To see what takes up space, open the **Storage** page. It counts every revision, and shows how the total grew over the last 90 days. Choose an artifact to see its revisions, and remove the earlier ones that you no longer need. The artifact link keeps working. The link to a removed revision says that it was removed, and leads to the latest one.

In CI, where no browser is available, set `ARTIFLOW_URL` and `ARTIFLOW_TOKEN`. To get a token, run `artiflow auth login --print-token --name ci` on your own computer.

## Let your coding agent publish

The Artiflow Skill teaches a coding agent to publish, revise, and delete artifacts when you ask for it, and never on its own initiative.

To install it, run this command in the project where you use your agent. To install it for all projects, add `--global`.

```sh
npx skills add endalk200/artiflow --skill artiflow
```

Then ask in plain words, such as "publish this report and give me the link". The agent offers to install the CLI and to connect it when that is needed.

## Know who can see what

- Anyone who has a link can open the artifact. If a link leaks, delete the artifact.
- Anyone who has a link can also open every earlier revision, by adding its number to the content link, such as `/c/STAjsfv4nTAogDL36YoI3jAe@1/`. A revision alone therefore cannot hide a secret that you published by mistake. Publish a corrected revision, and then remove the earlier one on the **Storage** page. Replace the secret as well, because someone may have copied it.
- Only you can see the list of artifacts, their tags, and the repository, branch, and folder they came from. To leave the last three out, publish with `--no-source`.
- HTML artifacts run in a browser sandbox, away from your Artiflow session. They can load libraries and call APIs, but they cannot use cookies or `localStorage`.
- A CLI token can publish, list, and delete. You can cancel each token on the **CLI tokens** page.

A file can be up to 100 MB. An artifact can have up to 500 files, which you can change with `MAX_FILES_PER_ARTIFACT` in [`apps/web/wrangler.jsonc`](apps/web/wrangler.jsonc).

## Develop Artiflow

You do not need a Cloudflare account to work on Artiflow. The database and the file storage run on your computer.

```sh
cp apps/web/.dev.vars.example apps/web/.dev.vars
```

Set `ARTIFLOW_OWNER_SECRET` in that file, run `bun run dev`, and open <http://localhost:8787>. To run the CLI from the repository, use `bun run artiflow` in place of `artiflow`.

Before you open a pull request, run the same checks as CI. The browser tests use your installed Google Chrome.

```sh
bun run format:check
bun run lint
bun run check-types
bun run test
```

[`GLOSSARY.md`](GLOSSARY.md) defines the words this project uses, and [`docs/adr`](docs/adr) records why it works the way it does.

## License

[MIT](LICENSE)
