# Open an artifact

Anyone who has a link can open an artifact in a browser without signing in. The artifact link shows it on an Artiflow page with its title and date. The content link shows the artifact alone, and can name an earlier revision.

## Sub-features

- `open-page` shows the title, the date, the number of files and the running artifact.
- `open-alone` shows the artifact without an Artiflow page around it.
- `open-revision` opens an earlier revision through its number.
- `open-files` lists the files of a folder without an entry, with a preview or a download for each.
- `open-image` shows an image on the artifact page.
- `open-pdf` shows a PDF on the artifact page.
- `open-copy` copies the artifact link, from the artifact page or from a row of the list.
- `open-missing` explains that a link leads nowhere.

## How to get to it (user POV)

- Open an artifact link, `/a/<id>`.
- Choose an artifact in the owner's list, or `Copy link` in its row.
- Open a content link, `/c/<id>/`, or choose `Open alone` on the artifact page.
- Open the content link of one revision, `/c/<id>@<number>/`.

## Driving it with verify

Preconditions:

- `v doctor` exits with 0.
- The three seed artifacts are listed by `v cli list`.

- **Artifact link.** Open it as someone who never signed in. Run `v browser --visitor open "/a/$(v id "Weekly report")"` and `v browser --visitor --frame wait text "chart ready"`. The text proves that the artifact's own script ran. `v browser --visitor snapshot` shows the heading `Weekly report`, the date and `3 files`.
- **From the list.** Choose the artifact as the owner. Run `v browser open /`, `v browser click link "Weekly report"` and `v browser --frame wait text "chart ready"`.
- **Copy link.** Choose `Copy link`. Run `v browser click button "Copy link"` and `v browser clipboard`. The output is the artifact link of `Weekly report`.
- **Copy link in the list.** Choose `Copy link` in a row. Run `v browser open /`, `v browser --row Budget click button "Copy link"` and `v browser clipboard`. The output is the artifact link of `Budget`, and the list stays open. Go back with `v browser click link "Weekly report"`.
- **Open alone.** Choose `Open alone`. Run `v browser click link "Open alone"`, then `v browser tabs`. A second tab is current, and its address is the content link. `v browser wait text "chart ready"` succeeds without `--frame`. Return with `v browser tab 0`.
- **Content link.** Request it directly. Run `v http "/c/$(v id "Weekly report")/"`. The status is `200`, the body is the page, and the `content-security-policy` header starts with `sandbox` and has no `allow-same-origin`.
- **Earlier revision.** Open both drafts. Run `v browser --visitor open "/c/$(v id Budget)@1/"` and `v browser --visitor wait heading "Budget, first draft"`. Then run `v browser --visitor open "/c/$(v id Budget)/"` and `v browser --visitor wait heading "Budget, second draft"`.
- **List of files.** Open a folder without an entry. Run `v browser --visitor open "/a/$(v id "Raw data")"` and `v browser --visitor --frame wait text "collected in March"`. The navigation `Files` lists both files, and there is no link `Open alone`.
- **File without a preview.** Choose `totals.bin`. Run `v browser --visitor click button "/totals.bin/"` and `v browser --visitor wait link "Download totals.bin"`. The heading reads `No preview for this file`.
- **Image.** Publish a picture and open it. Run `v cli publish "$PWD/apps/web/public/apple-touch-icon.png" --title "Icon"`, `v browser open "/a/$(v id Icon)"` and `v browser wait img Icon`. Then run `v browser shot open-image` and look at the picture.
- **PDF.** Publish a PDF and open it. Run `v cli publish invoice.pdf --title "Invoice"`, `v browser open "/a/$(v id Invoice)"`, `v browser wait heading Invoice` and `v browser shot open-pdf`. Look at the picture: it shows the page with `Invoice 42`.
- **Missing artifact.** Open a link to nothing. Run `v browser --visitor open /a/000000000000000000000000` and `v browser --visitor wait heading "There is no artifact here"`. `v http /c/000000000000000000000000/` answers `404`.
- **Proof.** Capture the artifact page of a visitor. Run `v browser --visitor open "/a/$(v id "Weekly report")"`, `v browser --visitor --frame wait text "chart ready"` and `v browser --visitor shot open-page`.

## Gotchas

- The artifact runs in a frame. Without `--frame`, its text is not found on the artifact page. On a content link there is no frame, so leave `--frame` out.
- `Open alone` opens a tab, and later commands act on it until you switch back.
- The button reads `Copied` for only two seconds, which can pass between two commands. Prove the copy with `v browser clipboard`.
- An earlier revision that the owner removed answers `410`. [See what is stored, and remove revisions](./see-and-free-storage.md) covers that.
- `/c/<id>/` answers `200` directly. It redirects only without the last slash, or when the entry is in a subfolder. Add `-L` to `v http` to follow that.
- The names of file buttons include the size, such as `notes.txt 19 B`, so match them with `/notes.txt/`.
- The viewer that shows a PDF is not in the accessibility tree. Only the screenshot proves it, and it can need a second to draw, so take another one when the page is empty.
- There is no video or audio among the seed files. Publish one with an absolute path to verify those previews.
