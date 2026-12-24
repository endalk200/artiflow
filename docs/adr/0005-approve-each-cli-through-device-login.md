# Approve Each CLI Through Device Login

The owner signs in to the browser with the owner secret. `artiflow auth login` opens the browser, where the signed-in owner approves that CLI, and the CLI receives its own token that the owner can cancel separately. We use Better Auth for sessions and device login. We rejected giving the owner secret to every CLI, because one leak would mean replacing it everywhere, and we rejected GitHub sign-in, because each self-hosted installation would have to register its own OAuth app.

## Consequences

- The owner secret never reaches a CLI, so an agent cannot use it to approve further CLIs.
- The owner needs a place to see and cancel CLI tokens.
- CI and cloud agents, which cannot open a browser, need a CLI token supplied to them.
