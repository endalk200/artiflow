# See what is stored, and remove revisions

The Storage page shows the owner how much space all published revisions use together, how that grew, and which artifacts use the most. The owner can remove earlier revisions for good while the artifact link keeps working. The link to a removed revision says what happened and leads to the latest one.

## Sub-features

- `storage-total` shows the total of all published revisions, and goes down after a removal.
- `storage-chart` shows the last 90 days, split into latest and earlier revisions, with details for the day under the pointer.
- `storage-list` lists the artifacts by the size of all their revisions, largest first, and folds the smaller ones.
- `storage-filter` narrows the list by repository, tag and when something was last published.
- `storage-remove` removes one earlier revision, or all of them, after a question.
- `storage-selection` removes the earlier revisions of a selection, or deletes the selection.
- `storage-removed-link` explains a removed revision to whoever opens its link.

## How to get to it (user POV)

- Choose `Storage` in the navigation while signed in, or open `/storage`.
- Open a filtered address, such as `/storage?tag=report`.
- Choose the title of an artifact to see its revisions, then `Open artifact`, `Remove revision <number>` or `Remove all <count> earlier`.
- Select artifacts with the checkboxes, then choose `Remove earlier revisions` or `Delete` above the list.
- Open the content link of a removed revision, `/c/<id>@<number>/`.

## Driving it with verify

Preconditions:

- `v doctor` exits with 0.
- The three seed artifacts are listed by `v cli list`, and no artifact has the title `Trimmed`.

- **Prepare.** Publish an artifact with three revisions. In one shell call, run `v cli publish budget-v1.html --title Trimmed --tag trimmed`, `ID=$(v id Trimmed)`, and `v cli publish budget-v2.html --artifact "$ID"` twice. `v http "/c/$ID@1/"` and `v http "/c/$ID@2/"` answer `200`.
- **Open the page.** Run `v browser open /`, `v browser click link Storage` and `v browser wait heading Storage`. `v browser snapshot` shows the total, the chart, and four artifacts, largest first.
- **Filter.** Run `v browser choose combobox Tag trimmed` and `v browser wait text "/^1 artifact, /"`. The address ends in `?tag=trimmed`, and the total above the chart stays the same. Run `v browser click button Clear` and `v browser wait text "/^4 artifacts, /"`.
- **See the revisions.** Run `v browser click button Trimmed` and `v browser wait list "Revisions of Trimmed"`. `v browser snapshot` shows three revisions. `Remove revision 1` and `Remove revision 2` are there, and nothing removes revision 3, which has the mark `Latest`.
- **Look before you remove.** Run `v browser click link "Open artifact"` and `v browser wait heading Trimmed`. `v browser tabs` shows the artifact link in a second tab. Return with `v browser tab 0`, where the revisions are still open.
- **Change your mind.** Run `v browser click button "Remove revision 1"`. The dialog `Remove revision 1 of “Trimmed”?` says how much this frees. Run `v browser click button "Keep it"` and `v browser wait button "Remove revision 1"`.
- **Remove one revision.** Run `v browser click button "Remove revision 1"`, `v browser click button "Remove for good"`, `v browser wait text "/^Removed 1 revision and freed/"` and `v browser gone button "Remove revision 1"`. The total above the chart is lower.
- **Its link has stopped.** Run `v http "/c/$(v id Trimmed)@1/"` for a `410`. The links with `@2` and `@3`, and the one without a number, still answer `200`.
- **The link explains itself.** Run `v browser --visitor open "/c/$(v id Trimmed)@1/"`, `v browser --visitor wait heading "This revision was removed"` and `v browser --visitor shot storage-removed-link`. Run `v browser --visitor click link "Open the latest revision"` and `v browser --visitor --frame wait heading "Budget, second draft"`.
- **Remove the rest from a selection.** Run `v browser click checkbox "Select Trimmed"`, `v browser wait text "1 selected"`, `v browser click button "/^Remove earlier revisions/"` and `v browser click button "Remove for good"`. Then `v browser wait text "/^Removed 1 revision/"` and `v browser gone button "Remove revision 2"` succeed, and `v http "/c/$(v id Trimmed)@2/"` answers `410`.
- **Delete from a selection.** Run `v browser click checkbox "Select Trimmed"`, `v browser click button "/^Delete/"` and `v browser click button "Delete for good"`. Then `v browser gone button Trimmed` and `v browser wait button Budget` succeed, and `v cli list --search Trimmed` prints `No artifacts found`.
- **Look at a day with the keyboard.** Run `v browser open /storage` and `v browser wait button Budget`, then `v browser press Tab` seven times. `v browser snapshot` shows the slider `Day` at `90`, and `v browser wait text "/ used, /"` succeeds. The box gives the date and what was used. Run `v browser press ArrowLeft`, and the slider goes to `89` and the box to the day before.
- **Visitors see nothing.** Run `v browser --visitor open /storage` and `v browser --visitor wait heading "Sign in to Artiflow"`.
- **Proof.** Capture the page on a wide screen and a phone, in both color schemes. Run `v browser open /storage`, `v browser wait button Budget` and `v browser shot storage-wide`. Run `v browser scheme dark` and `v browser shot storage-wide-dark`. Run `v browser size 390 844` and `v browser shot storage-phone-dark`. Run `v browser scheme light` and `v browser shot storage-phone`. Return with `v browser size 1200 800`. Look at the pictures: nothing is cut off, and the page does not scroll sideways.

## Gotchas

- A removal cannot be undone, so publish an artifact of your own. The recipe above uses `Trimmed`.
- Everything in a fresh run was published today, so the chart is flat until its last day.
- The chart is a picture with a name that gives its first and last total. The slider `Day` has the details of one day as its value. The box with them appears under a pointer, or while the slider has the focus.
- The total counts published revisions only. An unfinished upload does not change it.
- The page does not refresh by itself when the CLI publishes. Open it again.
- `v http` asks for anything, so it gets a short text with the `410`. Only a browser gets the page with the link.
- Opening the link to a removed revision in the browser adds a `410` to `v browser problems`. Any other line is a real problem.
- More than 13 artifacts are folded. Choose `Show <count> smaller artifacts` to see them all.
