# Grant Access by Artifact Link

Anyone who has an artifact's unguessable link can open it without signing in. Artifacts exist to be shown to other people and embedded in other places, such as documents, chats, and pull requests. The previous Artiflow required the owner's authenticated session, so nobody else could open a link and other tools could not embed an artifact. We accept that a leaked link exposes the artifact.

## Consequences

- Links must not be guessable, listed publicly, or indexed by search engines.
- Artifacts stay until they are deleted. Deletion is permanent, removes every revision, and must exist from the first release, because it is the only way to revoke a leaked link.
- Private artifacts, which would require sign-in to open, may be added later as an explicit choice per artifact.
