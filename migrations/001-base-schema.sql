CREATE TABLE IF NOT EXISTS sessions (
  session_id    TEXT PRIMARY KEY,
  project_path  TEXT NOT NULL,
  cwd           TEXT,
  git_branch    TEXT,
  slug          TEXT,
  version       TEXT,
  started_at    TEXT NOT NULL,
  last_event_at TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'idle',
  event_count   INTEGER NOT NULL DEFAULT 0,
  jsonl_path    TEXT NOT NULL,
  file_offset   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL REFERENCES sessions(session_id),
  event_type    TEXT NOT NULL,
  uuid          TEXT UNIQUE,
  parent_uuid   TEXT,
  timestamp     TEXT NOT NULL,
  model         TEXT,
  content_text  TEXT,
  tool_name     TEXT,
  token_input   INTEGER,
  token_output  INTEGER,
  raw           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_status (
  session_id    TEXT PRIMARY KEY REFERENCES sessions(session_id),
  project_path  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'idle',
  last_activity TEXT NOT NULL,
  current_task  TEXT,
  model         TEXT,
  slug          TEXT,
  git_branch    TEXT,
  total_input_tokens  INTEGER NOT NULL DEFAULT 0,
  total_output_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);
CREATE INDEX IF NOT EXISTS idx_events_type ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
CREATE INDEX IF NOT EXISTS idx_agent_status_status ON agent_status(status);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_path);
