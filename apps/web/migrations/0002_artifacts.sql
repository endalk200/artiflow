CREATE TABLE artifact (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  -- NULL until the first revision has been published, which keeps unfinished uploads invisible.
  current_revision INTEGER,
  repository TEXT,
  branch TEXT,
  directory TEXT,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX artifact_newest ON artifact (created_at DESC, id DESC);

CREATE TABLE revision (
  artifact_id TEXT NOT NULL REFERENCES artifact (id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  entry TEXT,
  -- JSON array of { path, size, contentType }.
  files TEXT NOT NULL,
  file_count INTEGER NOT NULL,
  total_size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  published_at INTEGER,
  PRIMARY KEY (artifact_id, number)
) STRICT;

CREATE TABLE artifact_tag (
  artifact_id TEXT NOT NULL REFERENCES artifact (id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (artifact_id, tag)
) STRICT, WITHOUT ROWID;

CREATE INDEX artifact_tag_by_tag ON artifact_tag (tag);

-- Artifacts whose stored files still have to be removed. A row disappears once its files are gone.
CREATE TABLE file_removal (
  artifact_id TEXT PRIMARY KEY,
  requested_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
