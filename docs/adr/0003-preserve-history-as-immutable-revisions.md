# Preserve History as Immutable Revisions

Publishing creates a new artifact unless the caller names an existing one, in which case it adds an immutable revision. The artifact link shows the latest revision, and each revision also has its own permanent link. We chose this over overwriting in place so that a link someone has already shared or discussed can keep pointing at exactly what they saw.

## Consequences

- A new revision does not hide earlier ones, so it cannot undo a leak. Anyone who has the artifact link can open every revision until the whole artifact is deleted.
- Revision numbers are never reused, not even when an upload is abandoned, so a permanent link can never show different content. Numbers can therefore have gaps.
- Revisions that are published at the same time all succeed, and the highest number is the latest. Nothing is lost, so we do not make callers resolve conflicts.
