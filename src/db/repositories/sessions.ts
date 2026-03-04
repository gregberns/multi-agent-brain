import type { Database } from '../connection.js';

// ── Row shape (matches the sessions table) ───────────────────────────────────

export interface SessionRow {
  session_id: string;
  project_path: string;
  cwd: string | null;
  git_branch: string | null;
  slug: string | null;
  version: string | null;
  started_at: string;
  last_event_at: string;
  status: string;
  event_count: number;
  jsonl_path: string;
  file_offset: number;
}

// ── Filter for listing sessions ──────────────────────────────────────────────

export interface SessionFilter {
  status?: string;
  projectPath?: string;
}

// ── Repository interface ─────────────────────────────────────────────────────

export interface SessionRepository {
  upsertSession(db: Database, session: SessionRow): void;
  getSession(db: Database, sessionId: string): SessionRow | undefined;
  listSessions(db: Database, filter?: SessionFilter): SessionRow[];
  updateFileOffset(db: Database, sessionId: string, offset: number): void;
  updateSessionStatus(db: Database, sessionId: string, status: string, lastEventAt: string): void;
}

// ── Implementation ───────────────────────────────────────────────────────────

export const sessionRepository: SessionRepository = {
  upsertSession(db: Database, session: SessionRow): void {
    db.run(
      `INSERT INTO sessions (
        session_id, project_path, cwd, git_branch, slug, version,
        started_at, last_event_at, status, event_count, jsonl_path, file_offset
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        project_path  = excluded.project_path,
        cwd           = excluded.cwd,
        git_branch    = excluded.git_branch,
        slug          = excluded.slug,
        version       = excluded.version,
        started_at    = excluded.started_at,
        last_event_at = excluded.last_event_at,
        status        = excluded.status,
        event_count   = excluded.event_count,
        jsonl_path    = excluded.jsonl_path,
        file_offset   = excluded.file_offset`,
      [
        session.session_id,
        session.project_path,
        session.cwd,
        session.git_branch,
        session.slug,
        session.version,
        session.started_at,
        session.last_event_at,
        session.status,
        session.event_count,
        session.jsonl_path,
        session.file_offset,
      ],
    );
  },

  getSession(db: Database, sessionId: string): SessionRow | undefined {
    return db.get<SessionRow>('SELECT * FROM sessions WHERE session_id = ?', [sessionId]);
  },

  listSessions(db: Database, filter?: SessionFilter): SessionRow[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter?.status) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.projectPath) {
      conditions.push('project_path = ?');
      params.push(filter.projectPath);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return db.all<SessionRow>(`SELECT * FROM sessions ${where} ORDER BY last_event_at DESC`, params);
  },

  updateFileOffset(db: Database, sessionId: string, offset: number): void {
    db.run('UPDATE sessions SET file_offset = ? WHERE session_id = ?', [offset, sessionId]);
  },

  updateSessionStatus(db: Database, sessionId: string, status: string, lastEventAt: string): void {
    db.run('UPDATE sessions SET status = ?, last_event_at = ? WHERE session_id = ?', [
      status,
      lastEventAt,
      sessionId,
    ]);
  },
};
