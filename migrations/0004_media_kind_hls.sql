-- Add the 'hls' media kind: X-sourced videos are archived as a rewritten
-- HLS ladder whose master playlist is served like any other media object.
CREATE TABLE media_new (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video','poster','hls')),
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  position INTEGER NOT NULL,
  UNIQUE(post_id, position)
);

INSERT INTO media_new (id, post_id, kind, r2_key, content_type, byte_size, width, height, position)
SELECT id, post_id, kind, r2_key, content_type, byte_size, width, height, position FROM media;

DROP TABLE media;
ALTER TABLE media_new RENAME TO media;
