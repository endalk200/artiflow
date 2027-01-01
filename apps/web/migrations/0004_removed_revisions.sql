-- Published revisions that the owner removed, so that their links can say so. A number that is in neither this table nor
-- `revision` was never published.
CREATE TABLE removed_revision (
  artifact_id TEXT NOT NULL REFERENCES artifact (id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  PRIMARY KEY (artifact_id, number)
) STRICT, WITHOUT ROWID;
