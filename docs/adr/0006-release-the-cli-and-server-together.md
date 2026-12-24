# Release the CLI and Server Together

Each release of Artiflow has one version and one Git tag, which cover both the CLI on npm and the server that people host. People update the two separately, so the CLI and the server also share a compatibility number. The CLI sends it with every request, and the server refuses a request with a different number before it does anything. The CLI then says which side to update.

The number goes up only when an older CLI or server would fail or do the wrong thing. We chose it over comparing release versions, which would force people to update both sides after every small fix. We chose it over explaining failures afterwards because a server ignores details it does not know. Asked to add a revision, an older server created a new artifact and reported success.

## Consequences

- People install the server from a release tag, because `main` can be ahead of the newest CLI.
- Every change to what the CLI and server send each other needs a decision about the compatibility number.
