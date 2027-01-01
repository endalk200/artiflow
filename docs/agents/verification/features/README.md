# Artiflow verification map

This directory is the maintained source for verifying the user-facing behavior of Artiflow. Read this index before driving the app, then use the matching feature file as the recipe. [`GLOSSARY.md`](../../../../GLOSSARY.md) defines the words used here, such as artifact link, content link and revision.

## Baseline preconditions

- `v` is defined, `v launch` printed `Ready`, and `v doctor` exits with 0, as the [runbook](../README.md) describes.
- The owner browser is signed in. The owner secret is `correct horse battery staple`.
- Only this verification run drives the instance.

### Seed artifacts

All were published from a folder named `finance`, whose repository is `acme/finance`. The latest is first in the list.

| Title           | Content                                                                              | Tags               | Branch           |
| --------------- | ------------------------------------------------------------------------------------ | ------------------ | ---------------- |
| `Weekly report` | A folder with `index.html`, a style and a script. The page shows `chart ready`       | `report`, `weekly` | `trunk`          |
| `Budget`        | Revision 1 reads `Budget, first draft`. Revision 2 reads `Budget, second draft`      | `report`           | `budget`         |
| `Raw data`      | A folder without an entry: `notes.txt` reads `collected in March`, plus `totals.bin` | none               | no source at all |

The seed files stay in the folder where `v cli` runs: `weekly-report/`, `raw-data/`, `budget-v1.html`, `budget-v2.html` and `invoice.pdf`.

## Driving conventions

- Start every recipe from the baseline state, unless its preconditions say otherwise.
- Treat every command as literal. Keep quoted names and flags unchanged.
- Find elements by ARIA role and accessible name. `v browser snapshot` prints both.
- Names match exactly. Write `/part of a name/` to match a regular expression.
- Use `v id "<title>"` for the id of an artifact. It fails when two artifacts share the title.
- After `v browser gone`, wait for something that must still be there. An empty or broken page also has no such element.
- Before you delete, prove that the content link answers `200`. Only then does the later `404` prove the deletion.
- Publish artifacts of your own for recipes that delete or revise, so that the seed artifacts stay as they are.

## Proof and skip reporting

- Browser proof includes `v browser shot <feature-id>`, which saves a screenshot and an accessibility tree.
- CLI proof is the command, its output and its exit code in `transcript.txt`.
- Proof of a change includes a read-only second view: the list, the artifact link or the content link.
- Record the feature id and the entry point with every piece of evidence.
- Report an unreachable path with the attempted command and the unmet precondition.
- Report each entry point as verified only through that entry point.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph that describes the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short ids with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and an observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands and observable proof.

## Features

- [Publish an artifact](./publish-an-artifact.md) covers publishing a file or folder, revisions, titles, tags, and publishing from CI.
- [Open an artifact](./open-an-artifact.md) covers the artifact link, the content link, earlier revisions, previews and the list of files.
- [Find, organize and delete artifacts](./find-and-delete-artifacts.md) covers the list, search, filters, editing a selection and deletion.
- [See what is stored, and remove revisions](./see-and-free-storage.md) covers the Storage page, its chart and filters, removing revisions, and the links to them.
- [Sign in as the owner](./sign-in-as-the-owner.md) covers the owner secret, a refused secret, signing out, and what a visitor cannot see.
- [Connect a CLI](./connect-a-cli.md) covers approving and denying a CLI, tokens for CI, logging out, and cancelling a token.

Not mapped yet: the Artiflow Skill, the hourly clean-up, and a CLI that is too old or too new for the server.
