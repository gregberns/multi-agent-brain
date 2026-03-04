-- Task board for multi-agent coordination
CREATE TABLE IF NOT EXISTS tasks (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  description     TEXT,
  status          TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  priority        TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  created_by      TEXT,           -- project path of creating agent
  assigned_to     TEXT,           -- project path of assigned agent
  parent_task_id  TEXT REFERENCES tasks(id),
  tags            TEXT,           -- JSON array of strings
  context         TEXT,           -- freeform notes / context
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at    TEXT
);

-- Append-only activity log for tasks
CREATE TABLE IF NOT EXISTS task_updates (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     TEXT NOT NULL REFERENCES tasks(id),
  session_id  TEXT,              -- which session made the update
  field       TEXT NOT NULL,     -- which field changed
  old_value   TEXT,
  new_value   TEXT,
  note        TEXT,              -- optional comment
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Project briefs for cross-session context
CREATE TABLE IF NOT EXISTS project_briefs (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  tags        TEXT,              -- JSON array of strings
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to ON tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_task_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at);
CREATE INDEX IF NOT EXISTS idx_task_updates_task ON task_updates(task_id);
CREATE INDEX IF NOT EXISTS idx_project_briefs_updated ON project_briefs(updated_at);
