# Sign in as the owner

The owner signs in with the owner secret to reach the list of artifacts, the CLI tokens and the page that connects a CLI. Everyone else sees the sign-in form on those pages, and signing out brings the form back.

## Sub-features

- `sign-in-form` shows the form in place of every page that belongs to the owner.
- `sign-in-accept` opens the page that was asked for.
- `sign-in-refuse` explains a wrong secret and stays on the form.
- `sign-out` ends the session.

## How to get to it (user POV)

- Open `/`, `/tokens` or `/connect` while signed out.
- Choose `Sign out` in the navigation.

## Driving it with verify

Preconditions:

- `v doctor` exits with 0, so the owner browser starts signed in.
- Fewer than five sign-ins were tried in the last minute.

- **Form on every page.** Open each page as a visitor. Run `v browser --visitor open /`, `v browser --visitor open /tokens` and `v browser --visitor open /connect`, each followed by `v browser --visitor wait heading "Sign in to Artiflow"`. No artifact title or token name is in `v browser --visitor snapshot`.
- **Sign out.** Go to the CLI tokens and choose `Sign out`. Run `v browser open /tokens`, `v browser click button "Sign out"` and `v browser wait heading "Sign in to Artiflow"`.
- **Still signed out.** Load the page again. Run `v browser open /tokens` and `v browser wait label "Owner secret"`.
- **Wrong secret.** Run `v browser fill label "Owner secret" "not the right secret"`, `v browser click button "Sign in"` and `v browser wait text "That is not the owner secret."`. The form stays.
- **Right secret.** Run `v browser fill label "Owner secret" "correct horse battery staple"`, `v browser click button "Sign in"` and `v browser wait heading "CLI tokens"`. The page that was asked for opens.
- **Session lasts.** Load another page. Run `v browser open /` and `v browser wait link "Weekly report"`.
- **Proof.** Run `v browser shot sign-in-accept` and `v browser --visitor shot sign-in-form`. `v doctor` exits with 0 again.

## Gotchas

- The server accepts five sign-ins a minute, and refused ones count. Launch uses one. Wait a minute after the limit.
- After `Sign out`, Doctor reports the owner browser as signed out until you sign in again. The recipe ends signed in for that reason.
- The refused secret leaves one `401` in `v browser problems`. That one is expected.
- Launch signs in without the form, so a successful launch says nothing about this feature.
