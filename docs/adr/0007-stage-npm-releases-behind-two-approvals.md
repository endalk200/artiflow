# Stage npm Releases Behind Two Approvals

A GitHub workflow packs the CLI and submits it to npm's staging area. The maintainer approves twice: on GitHub before the workflow can identify itself to npm, and on npm with two-factor authentication before the package becomes public. The first approval guards the workflow's npm identity. The second one lets the maintainer inspect the exact package that people will install.

The previous pipeline had the same two approvals, but it also had Changesets, a release pull request made by a bot, its own hardened copy of npm, and custom audit scripts. We left those out because they needed fixes of their own.

## Consequences

- Code from dependencies never runs in the job that can identify itself to npm. That job only verifies and stages a package that another job built and tested.
- No npm token is stored anywhere, and npm must refuse to publish this package with one.
- A release cannot finish without the maintainer.
