CREATE TABLE IF NOT EXISTS embeddings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      INTEGER REFERENCES events(id),
  session_id    TEXT REFERENCES sessions(session_id),
  chunk_index   INTEGER NOT NULL DEFAULT 0,
  content_hash  TEXT NOT NULL,
  embedding     BLOB,
  content_text  TEXT NOT NULL,
  created_at    TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_embeddings_session ON embeddings(session_id);
CREATE INDEX IF NOT EXISTS idx_embeddings_hash ON embeddings(content_hash);
