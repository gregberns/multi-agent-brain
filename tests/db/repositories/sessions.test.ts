import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../../src/db/connection.js';
import { runMigrations } from '../../../src/db/migrate.js';
import { sessionRepository, type SessionRow } from '../../../src/db/repositories/sessions.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

function makeSession(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    session_id: 'sess-001',
    project_path: '/home/user/project',
    cwd: '/home/user/project',
    git_branch: 'main',
    slug: 'my-project',
    version: '1.0.0',
    started_at: '2024-01-01T00:00:00Z',
    last_event_at: '2024-01-01T01:00:00Z',
    status: 'active',
    event_count: 10,
    jsonl_path: '/home/user/.claude/sessions/sess-001.jsonl',
    file_offset: 0,
    ...overrides,
  };
}

describe('Session repository', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
  });

  afterEach(() => {
    db.close();
  });

  it('should insert a new session', () => {
    const session = makeSession();
    sessionRepository.upsertSession(db, session);

    const result = sessionRepository.getSession(db, 'sess-001');
    expect(result).toBeDefined();
    expect(result!.session_id).toBe('sess-001');
    expect(result!.project_path).toBe('/home/user/project');
    expect(result!.status).toBe('active');
    expect(result!.event_count).toBe(10);
  });

  it('should upsert (update) an existing session', () => {
    const session = makeSession();
    sessionRepository.upsertSession(db, session);

    // Update with new values
    const updated = makeSession({
      status: 'idle',
      event_count: 25,
      last_event_at: '2024-01-01T02:00:00Z',
    });
    sessionRepository.upsertSession(db, updated);

    const result = sessionRepository.getSession(db, 'sess-001');
    expect(result!.status).toBe('idle');
    expect(result!.event_count).toBe(25);
    expect(result!.last_event_at).toBe('2024-01-01T02:00:00Z');
  });

  it('should return undefined for non-existent session', () => {
    const result = sessionRepository.getSession(db, 'nonexistent');
    expect(result).toBeUndefined();
  });

  it('should list all sessions ordered by last_event_at DESC', () => {
    sessionRepository.upsertSession(db, makeSession({ session_id: 's1', last_event_at: '2024-01-01T00:00:00Z' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's2', last_event_at: '2024-01-03T00:00:00Z' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's3', last_event_at: '2024-01-02T00:00:00Z' }));

    const all = sessionRepository.listSessions(db);
    expect(all).toHaveLength(3);
    expect(all[0].session_id).toBe('s2'); // most recent first
    expect(all[1].session_id).toBe('s3');
    expect(all[2].session_id).toBe('s1');
  });

  it('should filter sessions by status', () => {
    sessionRepository.upsertSession(db, makeSession({ session_id: 's1', status: 'active' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's2', status: 'idle' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's3', status: 'active' }));

    const active = sessionRepository.listSessions(db, { status: 'active' });
    expect(active).toHaveLength(2);
    expect(active.every((s) => s.status === 'active')).toBe(true);

    const idle = sessionRepository.listSessions(db, { status: 'idle' });
    expect(idle).toHaveLength(1);
    expect(idle[0].session_id).toBe('s2');
  });

  it('should filter sessions by project path', () => {
    sessionRepository.upsertSession(db, makeSession({ session_id: 's1', project_path: '/proj/a' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's2', project_path: '/proj/b' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's3', project_path: '/proj/a' }));

    const projA = sessionRepository.listSessions(db, { projectPath: '/proj/a' });
    expect(projA).toHaveLength(2);
    expect(projA.every((s) => s.project_path === '/proj/a')).toBe(true);
  });

  it('should filter sessions by both status and project path', () => {
    sessionRepository.upsertSession(db, makeSession({ session_id: 's1', status: 'active', project_path: '/proj/a' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's2', status: 'idle', project_path: '/proj/a' }));
    sessionRepository.upsertSession(db, makeSession({ session_id: 's3', status: 'active', project_path: '/proj/b' }));

    const result = sessionRepository.listSessions(db, { status: 'active', projectPath: '/proj/a' });
    expect(result).toHaveLength(1);
    expect(result[0].session_id).toBe('s1');
  });

  it('should update file offset', () => {
    sessionRepository.upsertSession(db, makeSession());

    sessionRepository.updateFileOffset(db, 'sess-001', 4096);

    const result = sessionRepository.getSession(db, 'sess-001');
    expect(result!.file_offset).toBe(4096);
  });

  it('should update session status and last_event_at', () => {
    sessionRepository.upsertSession(db, makeSession());

    sessionRepository.updateSessionStatus(db, 'sess-001', 'closed', '2024-01-02T00:00:00Z');

    const result = sessionRepository.getSession(db, 'sess-001');
    expect(result!.status).toBe('closed');
    expect(result!.last_event_at).toBe('2024-01-02T00:00:00Z');
  });

  it('should handle null optional fields', () => {
    const session = makeSession({
      cwd: null,
      git_branch: null,
      slug: null,
      version: null,
    });
    sessionRepository.upsertSession(db, session);

    const result = sessionRepository.getSession(db, 'sess-001');
    expect(result!.cwd).toBeNull();
    expect(result!.git_branch).toBeNull();
    expect(result!.slug).toBeNull();
    expect(result!.version).toBeNull();
  });
});
