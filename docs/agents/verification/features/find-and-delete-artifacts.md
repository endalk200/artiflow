# Find and delete artifacts

The owner sees everything they and their agents published, latest first, and narrows the list by title, tag, repository, branch or folder. Deleting an artifact asks first, and then stops its links for everyone. Both work in the browser and in the CLI.

## Sub-features

- `find-list` lists artifacts with their tags, source, size and age.
- `find-search` narrows the list by title while the owner types.
- `find-filter` narrows it by a tag or a source, and removes one filter at a time.
- `find-empty` tells an empty result from an empty Artiflow.
- `find-older` loads more than the latest 50 artifacts.
- `find-cli` lists and filters in the terminal.
- `delete-browser` deletes after a question.
- `delete-cli` deletes after a question, or at once with `--yes`.

## How to get to it (user POV)

- Open the Artiflow address while signed in, or choose `Artifacts` in the navigation.
- Open a filtered address, such as `/?tag=report`.
- Choose `Delete <title>` in a row of the list.
- Run `artiflow list` with `--search`, `--tag`, `--repo`, `--branch` or `--directory`.
- Run `artiflow delete <id or link>`, with or without `--yes`.

## Driving it with verify

Preconditions:

- `v doctor` exits with 0.
- The three seed artifacts are listed by `v cli list`, and no artifact has a title with `Doomed`.

- **List.** Open the list. Run `v browser open /` and `v browser wait link "Weekly report"`. `v browser snapshot` shows the three seed artifacts, latest first, with their tags and source.
- **Search.** Type in the search box. Run `v browser fill searchbox "Search titles" budget`, `v browser gone link "Weekly report"` and `v browser wait link Budget`. `v browser snapshot` shows that the address ends in `?search=budget`.
- **Empty result.** Search for something absent. Run `v browser fill searchbox "Search titles" volcano` and `v browser wait heading "Nothing matches these filters"`.
- **Clear.** Choose `Artifacts` in the navigation. Run `v browser click link Artifacts` and `v browser wait link "Weekly report"`. The search box is empty.
- **Filter by tag.** Choose a tag in a row. Run `v browser --row "Weekly report" click link report`, `v browser wait link "Remove filter: Tag report"`, `v browser gone link "Raw data"` and `v browser wait link Budget`. `Weekly report` stays too.
- **Add a filter.** Choose a branch as well. Run `v browser --row Budget click link budget`, `v browser gone link "Weekly report"` and `v browser wait link Budget`. Only `Budget` is left.
- **Remove a filter.** Choose the filter above the list. Run `v browser click link "Remove filter: Branch budget"` and `v browser wait link "Weekly report"`.
- **Filtered address.** Open one directly. Run `v browser open "/?repository=acme/finance"`, `v browser wait link "Weekly report"` and `v browser gone link "Raw data"`. The filter `Remove filter: Repository acme/finance` is above the list.
- **CLI list.** Run `v cli list --tag weekly`, `v cli list --branch budget`, `v cli list --directory finance` and `v cli list --repo acme/finance --json`. The first prints only `Weekly report`, the second only `Budget`, and the other two print both. `v cli list --search volcano` prints `No artifacts found` and exits with `0`.
- **Delete in the browser.** Publish an artifact to lose, and prove that its link works. Run `v cli publish budget-v1.html --title "Doomed one"` and `v http "/c/$(v id "Doomed one")/"`, which answers `200`. Keep that path. Run `v browser open /` and `v browser click button "Delete Doomed one"`. The dialog `Delete this artifact?` names the title. Run `v browser click button "Keep it"` and `v browser wait link "Doomed one"`. Repeat the first click, then run `v browser click button "Delete for good"`, `v browser gone link "Doomed one"` and `v browser wait link "Weekly report"`.
- **Links have stopped.** Request the path that answered `200`. Run `v http /c/<id>/` for a `404`, and `v cli list --search "Doomed one"` for `No artifacts found`.
- **Delete in the CLI.** In one shell call, run `v cli publish budget-v1.html --title "Doomed two"`, `ID=$(v id "Doomed two")`, `v http "/c/$ID/"` and `v cli delete "$ID"`. The link answers `200`. The delete exits with `1`, names the title and asks for `--yes`. In the same call, run `v cli delete "$ID" --yes` and `v http "/c/$ID/"`. It prints `Deleted <id>`, and the link answers `404`.
- **Delete with a question.** Run `v cli publish budget-v1.html --title "Doomed three"`, `v terminal start delete "$(v id "Doomed three")"`, `v terminal wait 'y/N'`, `v terminal keys y` and `v terminal wait '\[exit'`. The screen shows `Deleted <id>` and `[exit 0]`.
- **Older artifacts.** Fill more than one page. Run `v cli publish budget-v1.html --title "Paged first"`, then `seq 50 | xargs -P 5 -I{} docs/agents/verification/scripts/verify my-run cli publish budget-v1.html --title "Paged {}"` with your own run id. Run `v browser open "/?search=Paged"` and `v browser wait button "Show older artifacts"`. `v browser snapshot` does not list `Paged first`. Run `v browser click button "Show older artifacts"` and `v browser wait link "Paged first"`. The button is gone. `v cli list` prints that these are the latest 50.
- **Proof.** Capture a filtered list. Run `v browser open "/?tag=report"`, `v browser wait link "Remove filter: Tag report"` and `v browser shot find-filter`.

## Gotchas

- Search follows the typing after a short pause. Wait for a link to go or for the empty message, not for a fixed time.
- The same tag, such as `report`, is a link in many rows. Use `--row <title>`.
- The filter above the list is also a list item. `--row report` can match it, so name the row by the title of the artifact.
- **Older artifacts** pushes the seed artifacts off the first page, so run it last.
- The list does not refresh by itself when the CLI publishes. Open the page again.
