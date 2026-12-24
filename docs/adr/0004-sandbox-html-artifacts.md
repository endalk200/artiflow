# Sandbox HTML Artifacts Instead of Restricting Them

HTML artifacts may run any script, load any library, and call any API, because the owner chooses what to publish. They run in a browser sandbox with an opaque origin, separate from the owner's signed-in session, because an artifact can contain code the owner has not read and that code must not be able to list or delete other artifacts. We chose the sandbox over a second domain, which every self-hosted installation would have to set up.

## Consequences

- HTML artifacts cannot use cookies, `localStorage`, or other storage tied to an origin.
- The sandbox must also apply when an artifact is opened directly from its content link, not only when it is embedded in the Artiflow page.
- An artifact's own files must be served so that a page with an opaque origin can load them.
