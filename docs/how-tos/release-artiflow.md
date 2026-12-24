# Release Artiflow

A release puts the CLI on npm and gives the CLI and the server the same tag, such as `v0.5.0`. [ADR 0006](../adr/0006-release-the-cli-and-server-together.md) and [ADR 0007](../adr/0007-stage-npm-releases-behind-two-approvals.md) explain why it works this way.

## Release a version

Finish one release before you merge the next one. Until the tag exists, also leave pull requests that change a file in `.github/workflows` open, because GitHub can refuse the tag after such a change.

1. Open a pull request that changes these three together:
   - The version in `apps/cli/package.json`. While the version is below 1.0, raise the minor version for a breaking change and the patch version for anything else.
   - `apps/cli/CHANGELOG.md`. Add a section whose heading is only the version, such as `## 0.5.0`. The section becomes the text of the GitHub Release.
   - The release tag in `README.md`, which the steps to install and to update Artiflow both name.
2. Merge the pull request into `main`. The **Release** workflow starts, tests the repository, and packs the CLI.
3. When the workflow asks for approval, check its commit and its version. Then approve the `npm-production` deployment on GitHub.
4. Wait until the workflow has finished, and check that the new tag and the draft GitHub Release exist. If one is missing, read [Recover from a problem](#recover-from-a-problem) before you continue.
5. Open **Staged Packages** in your npm account. Check the version, the files, and the commit in the provenance. Then approve the package with two-factor authentication. The version is now public.
6. Install the version in an empty folder and run it:

   ```sh
   npm install artiflow@0.5.0
   npx artiflow --version
   ```

7. Publish the draft GitHub Release.

## Test the package without a release

```sh
bun run --cwd apps/cli check-package
```

This command packs the CLI, checks the files in the package, installs it in a temporary folder, and runs it. CI and the release workflow run the same check.

## Recover from a problem

- **A job failed.** Select **Re-run failed jobs** in the same workflow run, so that the release keeps its commit. If the cause is in the code, fix it in a new pull request. The workflow starts only when `apps/cli/package.json` or the workflow file changes, so raise the version as well if the fix changes neither.
- **npm says that the version is already staged.** An earlier run staged it. Reject that package on npm, and re-run the failed job. If you approve it instead, the workflow cannot create the tag any more.
- **GitHub refuses the tag, or the version is public without a tag.** Create the tag on the commit that the workflow run shows:

  ```sh
  git fetch origin
  git push origin <commit>:refs/tags/v0.5.0
  ```

  Then re-run the failed job, which accepts the tag and drafts the GitHub Release. If the job cannot run any more, draft the GitHub Release for the tag yourself.

- **The package has expired.** GitHub keeps it for 30 days. Select **Re-run all jobs** to make it again.
- **You rejected the package on npm.** The tag already exists and cannot be moved or deleted. Delete the draft GitHub Release, fix the problem, and release a higher version.
- **A public version is broken.** Release a higher version with the fix, then deprecate the broken one:

  ```sh
  npm deprecate artiflow@0.5.0 "This version is broken. Install 0.5.1."
  ```

## Settings that a release relies on

These settings are not in the repository. If a release fails without a clear reason, compare them.

On npm, in the settings of the `artiflow` package:

- The trusted publisher is the repository `endalk200/artiflow` with the workflow `publish-npm.yml` and the environment `npm-production`. It allows only `npm stage publish`. If you create it again, release within two days, because npm removes a trusted publisher that has not published by then.
- Publishing access requires two-factor authentication and disallows tokens that bypass it.

On GitHub, in the settings of the repository:

- The `npm-production` environment requires a reviewer, accepts only `main`, and does not let administrators skip the approval.
- `main` requires the `Quality Gate` and `Analyze` checks, also for administrators.
- A ruleset stops everyone from deleting or moving `v*` tags.
