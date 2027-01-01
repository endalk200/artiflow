# Preserve History as Immutable Revisions

Publishing creates a new artifact unless the caller names an existing one, in which case it adds an immutable revision. The artifact link shows the latest revision, and each revision also has a link of its own. We chose this over overwriting in place so that a link someone has already shared or discussed can keep pointing at exactly what they saw.

A revision never changes, but the owner can remove an earlier one for good. We first kept every revision until the whole artifact was deleted. That left the owner no way to take back one revision, such as one with a secret in it, without also breaking the artifact link.

## Consequences

- A new revision does not hide earlier ones, so it cannot undo a leak. Anyone who has the artifact link can open every earlier revision until the owner removes it. Someone may have copied a secret by then, so it still has to be replaced.
- The link to a removed revision says that the revision was removed, and leads to the latest one. Artiflow therefore keeps the numbers of removed revisions, and nothing else about them.
- The latest revision cannot be removed on its own, because the artifact link shows it. The owner publishes a new one first, or deletes the artifact.
- Nothing removes a revision automatically, because that could break a shared link without the owner noticing.
- Revision numbers are never reused, not even when an upload is abandoned or a revision is removed, so the link to a revision can never show different content. Numbers can therefore have gaps.
- Revisions that are published at the same time all succeed, and the highest number is the latest. Nothing is lost, so we do not make callers resolve conflicts.
