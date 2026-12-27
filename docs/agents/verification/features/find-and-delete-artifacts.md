# Find, organize and delete artifacts

The owner sees everything they and their agents published, latest first, and narrows the list by title, tag, repository, branch or folder. In the browser, the owner selects artifacts to change their repository and tags. Deleting asks first, and then stops the links for everyone.

## Sub-features

- `find-list` lists artifacts with their tags, source, size and age.
- `find-search` narrows the list by title while the owner types.
- `find-filter` narrows it by a tag or a source, and removes one filter at a time.
- `find-counts` shows how many artifacts each repository and tag has, and how many have no repository.
- `find-empty` tells an empty result from an empty Artiflow.
- `find-older` loads more than the latest 50 artifacts.
- `find-cli` lists and filters in the terminal.
- `organize-select` selects one artifact, a range, or all that are listed.
- `organize-edit` sets the repository, and adds and removes tags, for everything that is selected.
- `delete-browser` deletes one artifact or a selection after a question.
- `delete-cli` deletes after a question, or at once with `--yes`.

## How to get to it (user POV)

- Open the Artiflow address while signed in, or choose `Artifacts` in the navigation.
- Open a filtered address, such as `/?tag=report`.
- Choose a repository or a tag above the list, or in a row.
- Select artifacts with the checkboxes `Select <title>` or `Select all`, then choose `Edit` or `Delete` above the list. Hold Shift to select everything in between.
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
- **Counts.** Look at the choices above the list. Run `v browser open /`, `v browser wait link "acme/finance 2"`, `v browser wait link "report 2"` and `v browser click link "No repository 1"`. Then `v browser gone link Budget` and `v browser wait link "Raw data"` succeed, and `Remove filter: No repository` is above the list.
- **Select a range.** Select one artifact, then another with Shift. Run `v browser open /`, `v browser click checkbox "Select Weekly report"` and `v browser wait text "1 selected"`. Run `v browser --shift click checkbox "Select Raw data"` and `v browser wait text "3 selected"`. `v browser snapshot` shows that `Select Budget`, which is in between, is checked too. Run `v browser click checkbox "Select Budget"` and `v browser wait text "2 selected"`.
- **Edit a selection.** Publish two artifacts to change. Run `v cli publish budget-v1.html --title "Sorted one" --tag draft --no-source` and `v cli publish budget-v1.html --title "Sorted two" --no-source`. Run `v browser open "/?search=Sorted"`, `v browser click checkbox "Select all"`, `v browser wait text "2 selected"` and `v browser click button Edit`. The dialog `Edit 2 artifacts` shows the tag `draft` with `1 of 2`. Run `v browser fill textbox Repository https://github.com/acme/sorted.git`, `v browser click button "Remove draft"`, `v browser fill textbox Tags final` and `v browser click button Save`. Then `v browser wait link "acme/sorted 2"` succeeds, and `v cli list --repo acme/sorted --json` lists both with the tag `final` only.
- **Delete a selection.** Continue with the same two. Run `v browser click checkbox "Select all"`, `v browser click button Delete`, `v browser wait heading "Delete 2 artifacts?"` and `v browser click button "Delete for good"`. Then `v browser wait heading "Nothing matches these filters"` succeeds, and `v cli list --search Sorted` prints `No artifacts found`.
- **CLI list.** Run `v cli list --tag weekly`, `v cli list --branch budget`, `v cli list --directory finance` and `v cli list --repo acme/finance --json`. The first prints only `Weekly report`, the second only `Budget`, and the other two print both. `v cli list --search volcano` prints `No artifacts found` and exits with `0`.
- **Delete in the browser.** Publish an artifact to lose, and prove that its link works. Run `v cli publish budget-v1.html --title "Doomed one"` and `v http "/c/$(v id "Doomed one")/"`, which answers `200`. Keep that path. Run `v browser open /` and `v browser click button "Delete Doomed one"`. The dialog `Delete this artifact?` names the title. Run `v browser click button "Keep it"` and `v browser wait link "Doomed one"`. Repeat the first click, then run `v browser click button "Delete for good"`, `v browser gone link "Doomed one"` and `v browser wait link "Weekly report"`.
- **Links have stopped.** Request the path that answered `200`. Run `v http /c/<id>/` for a `404`, and `v cli list --search "Doomed one"` for `No artifacts found`.
- **Delete in the CLI.** In one shell call, run `v cli publish budget-v1.html --title "Doomed two"`, `ID=$(v id "Doomed two")`, `v http "/c/$ID/"` and `v cli delete "$ID"`. The link answers `200`. The delete exits with `1`, names the title and asks for `--yes`. In the same call, run `v cli delete "$ID" --yes` and `v http "/c/$ID/"`. It prints `Deleted <id>`, and the link answers `404`.
- **Delete with a question.** Run `v cli publish budget-v1.html --title "Doomed three"`, `v terminal start delete "$(v id "Doomed three")"`, `v terminal wait 'y/N'`, `v terminal keys y` and `v terminal wait '\[exit'`. The screen shows `Deleted <id>` and `[exit 0]`.
- **Older artifacts.** Fill more than one page. Run `v cli publish budget-v1.html --title "Paged first"`, then `seq 50 | xargs -P 5 -I{} docs/agents/verification/scripts/verify my-run cli publish budget-v1.html --title "Paged {}"` with your own run id. Run `v browser open "/?search=Paged"` and `v browser wait button "Show older artifacts"`. `v browser snapshot` does not list `Paged first`. Run `v browser click button "Show older artifacts"` and `v browser wait link "Paged first"`. The button is gone. `v cli list` prints that these are the latest 50.
- **Proof.** Capture a filtered list. Run `v browser open "/?tag=report"`, `v browser wait link "Remove filter: Tag report"` and `v browser shot find-filter`.
- **Empty Artiflow.** Use a fresh run of its own, because this deletes the seed artifacts. Run `v browser open /`, `v browser click checkbox "Select all"`, `v browser wait text "3 selected"`, `v browser click button Delete` and `v browser click button "Delete for good"`. Then `v browser wait heading "Nothing published yet"` succeeds, and `v cli list` prints `No artifacts found`.

## Gotchas

- Search follows the typing after a short pause. Wait for a link to go or for the empty message, not for a fixed time.
- The same tag, such as `report`, is a link in many rows. Use `--row <title>`.
- The filter above the list is also a list item. `--row report` can match it, so name the row by the title of the artifact.
- A choice above the list has its count in its name, such as `report 2`. Artifacts that a run left behind change these numbers.
- Another filter or another search clears the selection.
- **Older artifacts** pushes the seed artifacts off the first page, so run it last.
- The list does not refresh by itself when the CLI publishes. Open the page again.
