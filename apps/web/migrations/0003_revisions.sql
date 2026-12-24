-- The highest revision number that was ever given out. An abandoned revision disappears, but its number is never used
-- again, because its files can still be stored under it.
ALTER TABLE artifact ADD COLUMN last_revision INTEGER NOT NULL DEFAULT 1;

-- What a revision changes about its artifact once it is published. NULL keeps the title, and the tags are a JSON array.
ALTER TABLE revision ADD COLUMN new_title TEXT;
ALTER TABLE revision ADD COLUMN new_tags TEXT NOT NULL DEFAULT '[]';

-- The owner's list shows the artifact with the latest revision first.
CREATE INDEX revision_newest ON revision (created_at DESC, artifact_id DESC);
CREATE INDEX revision_unpublished ON revision (created_at) WHERE published_at IS NULL;

-- Abandoned revisions whose stored files still have to be removed, while their artifact stays.
CREATE TABLE revision_file_removal (
  artifact_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  requested_at INTEGER NOT NULL,
  PRIMARY KEY (artifact_id, number)
) STRICT, WITHOUT ROWID;
