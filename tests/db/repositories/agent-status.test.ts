import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../../src/db/connection.js';
import { runMigrations } from '../../../src/db/migrate.js';
import { sessionRepository } from '../../../src/db/repositories/sessions.js';
import { agentStatusRepository, type AgentStatusRow } from '../../../src/db/repositories/agent-status.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

/** Insert a parent session so foreign key constraints are satisfied. */
function insertTestSession(db: Database, sessionId: string): void {
  sessionRepository.upsertSession(db, {
    session_id: sessionId,
    project_path: '/home/user/project',
    cwd: '/home/user/project',
    git_branch: 'main',
    slug: 'my-project',
    version: '1.0.0',
    started_at: '2024-01-01T00:00:00Z',
    last_event_at: '2024-01-01T01:00:00Z',
    status: 'active',
    event_count: 0,
    jsonl_path: '/home/user/.claude/sessions/test.jsonl',
    file_offset: 0,
  });
}

function makeAgentStatus(overrides: Partial<AgentStatusRow> = {}): AgentStatusRow {
  return {
    session_id: 'sess-001',
    project_path: '/home/user/project',
    status: 'active',
    last_activity: '2024-01-01T01:00:00Z',
    current_task: 'Working on feature X',
    model: 'claude-3-opus',
    slug: 'my-project',
    git_branch: 'main',
    total_input_tokens: 5000,
    total_output_tokens: 2000,
    ...overrides,
  };
}

describe('Agent status repository', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    insertTestSession(db, 'sess-001');
  });

  afterEach(() => {
    db.close();
  });

  it('should insert a new agent status', () => {
    const status = makeAgentStatus();
    agentStatusRepository.upsertAgentStatus(db, status);

    const result = agentStatusRepository.getAgentStatus(db, 'sess-001');
    expect(result).toBeDefined();
    expect(result!.session_id).toBe('sess-001');
    expect(result!.status).toBe('active');
    expect(result!.current_task).toBe('Working on feature X');
    expect(result!.model).toBe('claude-3-opus');
    expect(result!.total_input_tokens).toBe(5000);
    expect(result!.total_output_tokens).toBe(2000);
  });

  it('should upsert (update) an existing agent status', () => {
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus());

    // Update with new values
    agentStatusRepository.upsertAgentStatus(
      db,
      makeAgentStatus({
        status: 'idle',
        current_task: null,
        total_input_tokens: 10000,
        total_output_tokens: 4000,
      }),
    );

    const result = agentStatusRepository.getAgentStatus(db, 'sess-001');
    expect(result!.status).toBe('idle');
    expect(result!.current_task).toBeNull();
    expect(result!.total_input_tokens).toBe(10000);
    expect(result!.total_output_tokens).toBe(4000);
  });

  it('should return undefined for non-existent agent status', () => {
    const result = agentStatusRepository.getAgentStatus(db, 'nonexistent');
    expect(result).toBeUndefined();
  });

  it('should list all agent statuses', () => {
    insertTestSession(db, 'sess-002');
    insertTestSession(db, 'sess-003');

    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'sess-001', last_activity: '2024-01-01T00:00:00Z' }));
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'sess-002', last_activity: '2024-01-03T00:00:00Z' }));
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'sess-003', last_activity: '2024-01-02T00:00:00Z' }));

    const all = agentStatusRepository.listAgentStatuses(db);
    expect(all).toHaveLength(3);
    // Ordered by last_activity DESC
    expect(all[0].session_id).toBe('sess-002');
    expect(all[1].session_id).toBe('sess-003');
    expect(all[2].session_id).toBe('sess-001');
  });

  it('should filter agent statuses by status', () => {
    insertTestSession(db, 'sess-002');
    insertTestSession(db, 'sess-003');

    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'sess-001', status: 'active' }));
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'sess-002', status: 'idle' }));
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'sess-003', status: 'active' }));

    const active = agentStatusRepository.listAgentStatuses(db, { status: 'active' });
    expect(active).toHaveLength(2);
    expect(active.every((s) => s.status === 'active')).toBe(true);

    const idle = agentStatusRepository.listAgentStatuses(db, { status: 'idle' });
    expect(idle).toHaveLength(1);
    expect(idle[0].session_id).toBe('sess-002');
  });

  it('should quick-update status and current task', () => {
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus());

    agentStatusRepository.updateStatus(db, 'sess-001', 'idle', 'Finished task');

    const result = agentStatusRepository.getAgentStatus(db, 'sess-001');
    expect(result!.status).toBe('idle');
    expect(result!.current_task).toBe('Finished task');
  });

  it('should quick-update status without current task (clears it)', () => {
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus());

    agentStatusRepository.updateStatus(db, 'sess-001', 'closed');

    const result = agentStatusRepository.getAgentStatus(db, 'sess-001');
    expect(result!.status).toBe('closed');
    expect(result!.current_task).toBeNull();
  });

  it('should handle null optional fields', () => {
    agentStatusRepository.upsertAgentStatus(
      db,
      makeAgentStatus({
        current_task: null,
        model: null,
        slug: null,
        git_branch: null,
      }),
    );

    const result = agentStatusRepository.getAgentStatus(db, 'sess-001');
    expect(result!.current_task).toBeNull();
    expect(result!.model).toBeNull();
    expect(result!.slug).toBeNull();
    expect(result!.git_branch).toBeNull();
  });

  it('should set updated_at on upsert', () => {
    agentStatusRepository.upsertAgentStatus(db, makeAgentStatus());

    const result = agentStatusRepository.getAgentStatus(db, 'sess-001');
    expect(result!.updated_at).toBeDefined();
    // updated_at should be a valid date string
    expect(new Date(result!.updated_at!).toString()).not.toBe('Invalid Date');
  });
});
