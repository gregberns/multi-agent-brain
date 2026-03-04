import { describe, it, expect, afterEach } from 'vitest';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

describe('Migrations', () => {
  let db: Database;

  afterEach(() => {
    db?.close();
  });

  it('should run all migrations on a fresh database', () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);

    // Verify sessions table exists
    const sessions = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='sessions'",
    );
    expect(sessions).toBeDefined();

    // Verify events table exists
    const events = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='events'",
    );
    expect(events).toBeDefined();

    // Verify agent_status table exists
    const agentStatus = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='agent_status'",
    );
    expect(agentStatus).toBeDefined();

    // Verify embeddings table exists (migration 002)
    const embeddings = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='embeddings'",
    );
    expect(embeddings).toBeDefined();

    // Verify coordination tables exist (migration 003)
    const tasks = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='tasks'",
    );
    expect(tasks).toBeDefined();

    const briefs = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='project_briefs'",
    );
    expect(briefs).toBeDefined();
  });

  it('should track applied migrations in the _migrations table', () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);

    const applied = db.all<{ filename: string }>('SELECT filename FROM _migrations ORDER BY filename');
    expect(applied).toHaveLength(3);
    expect(applied[0].filename).toBe('001-base-schema.sql');
    expect(applied[1].filename).toBe('002-embeddings.sql');
    expect(applied[2].filename).toBe('003-coordination.sql');
  });

  it('should be idempotent - running twice is safe', () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    runMigrations(db, MIGRATIONS_DIR);

    const applied = db.all<{ filename: string }>('SELECT filename FROM _migrations ORDER BY filename');
    expect(applied).toHaveLength(3);
  });

  it('should skip already-applied migrations', () => {
    db = new Database(':memory:');

    // Run first time
    runMigrations(db, MIGRATIONS_DIR);

    // Insert some data to verify it survives a second run
    db.run(
      `INSERT INTO sessions (session_id, project_path, started_at, last_event_at, jsonl_path)
       VALUES (?, ?, ?, ?, ?)`,
      ['test-session', '/tmp/project', '2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z', '/tmp/test.jsonl'],
    );

    // Run again
    runMigrations(db, MIGRATIONS_DIR);

    // Data should still be there
    const session = db.get<{ session_id: string }>('SELECT * FROM sessions WHERE session_id = ?', [
      'test-session',
    ]);
    expect(session).toBeDefined();
    expect(session!.session_id).toBe('test-session');
  });

  it('should handle missing migrations directory gracefully', () => {
    db = new Database(':memory:');
    // Should not throw
    runMigrations(db, '/nonexistent/directory');

    // _migrations table should still be created
    const table = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'",
    );
    expect(table).toBeDefined();
  });
});
