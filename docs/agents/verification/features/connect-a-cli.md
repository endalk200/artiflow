# Connect a CLI

The owner connects a CLI by running a login command and approving it in the browser, after checking that both show the same code. The browser lists every connected CLI, and the owner can cancel each one.

## Sub-features

- `connect-approve` connects a CLI through the address it prints.
- `connect-code` connects it by typing the code.
- `connect-deny` refuses a CLI.
- `connect-invalid` explains a code that is not valid.
- `connect-ci` prints a token for CI without saving it.
- `connect-status` tells whether a CLI is connected.
- `connect-logout` disconnects a CLI and cancels its token.
- `connect-cancel` cancels the token of a CLI from the browser.

## How to get to it (user POV)

- Run `artiflow auth login <address>`, then open the address it prints.
- Choose `Connect a CLI` in the navigation, and type the code.
- Run `artiflow auth login <address> --print-token --name <name>` for CI.
- Run `artiflow auth status` or `artiflow auth logout`.
- Choose `CLI tokens` in the navigation.

## Driving it with verify

Preconditions:

- `v doctor` exits with 0.
- `URL` holds the address of this run: `URL=$(v cli auth status | sed 's/^Connected to //')`.
- `CODE` is set again with `CODE=$(v terminal code)` in every shell call that uses it.
- `v cli --computer laptop auth status` exits with `1`, so that computer is not connected yet.

- **Ask.** Start a login on another computer. Run `v terminal start --computer laptop auth login "$URL" --no-browser --name "new laptop"` and `CODE=$(v terminal code)`. `v terminal wait 'shows this code'` prints the address with the code, and the code again with a dash.
- **Approve.** Open the printed address. Run `v browser open "/connect?user_code=$CODE"` and `v browser wait text "new laptop"`. `v browser snapshot` shows the same code with the same dash. Run `v browser shot connect-approve`, `v browser click button Approve` and `v browser wait heading "The CLI is connected"`.
- **Connected.** Return to the terminal. Run `v terminal wait '\[exit'`. It shows `Connected to <address>` and `[exit 0]`. `v cli --computer laptop auth status` exits with `0`.
- **Cancel the token.** Choose `CLI tokens`. Run `v browser click link "CLI tokens"`, `v browser click button "Cancel token of new laptop"`, `v browser click button "Cancel token"` and `v browser gone text "new laptop"`. `v cli --computer laptop list` exits with `1` and says that the token was not accepted, while `v cli list` still works.
- **Type the code.** Start a login again as in **Ask**, with `--computer typed` and `--name "typed laptop"`, and set `CODE`. Run `v browser click link "Connect a CLI"`, `v browser fill label "Enter the code that the CLI shows" "$CODE"`, `v browser click button Continue` and `v browser wait text "typed laptop"`. Approve it, and wait for `\[exit`.
- **Log out.** Run `v cli --computer typed auth logout`. It prints `Disconnected from <address>`. Run `v browser open /tokens`, `v browser wait text "seed laptop"` and `v browser gone text "typed laptop"`.
- **Deny.** Start a login with `--computer stranger` and `--name "stranger"`, and set `CODE`. Run `v browser open "/connect?user_code=$CODE"`, `v browser click button Deny` and `v browser wait heading "Request denied"`. `v terminal wait '\[exit'` shows `The request was denied in the browser` and `[exit 1]`.
- **Code that is not valid.** Run `v browser open "/connect?user_code=ZZZZ9999"` and `v browser wait heading "This CLI cannot be connected"`.
- **Token for CI.** Run `v terminal start --computer ci auth login "$URL" --no-browser --print-token --name ci` and set `CODE`. Open the address and approve as in **Approve**. Run `TOKEN=$(v terminal wait '\[exit 0' | tail -2 | head -1)`. `v ci "$TOKEN" auth status` exits with `0`, and `v cli --computer ci auth status` exits with `1`, because nothing was saved.
- **Proof.** Capture the tokens. Run `v browser open /tokens`, `v browser wait text "seed laptop"` and `v browser shot connect-tokens`.

## Gotchas

- Always pass `--no-browser`. Without it, the CLI opens the page in the real browser of whoever uses this computer.
- The CLI asks every five seconds whether it was approved, so `v terminal wait '\[exit'` needs a moment.
- `v terminal start` ends the terminal before it. Finish one login before you start the next.
- Do not cancel or log out `seed laptop`. `v cli` and Doctor depend on it.
- Launch connects `seed laptop` without the approval page, so a successful launch says nothing about this feature.
- Codes expire after ten minutes.
- The code that is not valid leaves one `400` in `v browser problems`. That one is expected.
