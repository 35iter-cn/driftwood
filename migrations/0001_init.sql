CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  canonical_url TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('twitter','youtube','generic')),
  author_name TEXT,
  author_handle TEXT,
  text TEXT,
  published_at INTEGER,
  ingested_at INTEGER NOT NULL,
  hidden_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('pending','ready','failed','hidden')),
  fail_reason TEXT,
  report_count INTEGER NOT NULL DEFAULT 0,
  media_skipped INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_posts_feed ON posts(status, ingested_at DESC);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  position INTEGER NOT NULL,
  UNIQUE(post_id, position)
);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_hash TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('copyright','inappropriate','broken','duplicate','other')),
  note TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(post_id, reporter_hash)
);

CREATE TABLE rate_limits (
  scope TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (scope, window_start)
);
