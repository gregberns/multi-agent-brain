import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { createServer } from '../src/server.js';
import { agentStatusRepository } from '../src/db/repositories/agent-status.js';
import { sessionRepository } from '../src/db/repositories/sessions.js';
import { eventRepository } from '../src/db/repositories/events.js';
import type { AgentStatusRow } from '../src/db/repositories/agent-status.js';
import type { SessionRow } from '../src/db/repositories/sessions.js';
import type { EventRow } from '../src/db/repositories/events.js';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

// ── Test data factories ────────────────────────────────────────────────────

function makeAgentStatus(overrides: Partial<AgentStatusRow> = {}): AgentStatusRow {
  return {
    session_id: 'agent-001',
    project_path: '/home/user/project',
    status: 'active',
    last_activity: '2024-01-01T12:00:00Z',
    current_task: 'Implementing feature X',
    model: 'claude-sonnet-4-20250514',
    slug: 'my-agent',
    git_branch: 'feature/x',
    total_input_tokens: 5000,
    total_output_tokens: 3000,
    ...overrides,
  };
}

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

function makeEvent(overrides: Partial<EventRow> = {}): EventRow {
  return {
    session_id: 'sess-001',
    event_type: 'assistant',
    uuid: 'evt-001',
    parent_uuid: null,
    timestamp: '2024-01-01T00:30:00Z',
    model: 'claude-sonnet-4-20250514',
    content_text: 'Hello, I can help with that.',
    tool_name: null,
    token_input: 100,
    token_output: 50,
    raw: '{}',
    ...overrides,
  };
}

/**
 * Helper: insert a session row to satisfy agent_status FK constraint.
 */
function ensureSession(db: Database, sessionId: string): void {
  sessionRepository.upsertSession(db, makeSession({
    session_id: sessionId,
    jsonl_path: `/tmp/${sessionId}.jsonl`,
  }));
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('Fastify REST API', () => {
  let db: Database;
  let fastify: FastifyInstance;

  beforeEach(async () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    fastify = await createServer(db, { logger: false });
  });

  afterEach(async () => {
    await fastify.close();
    db.close();
  });

  // ── Health check ───────────────────────────────────────────────────────

  describe('GET /health', () => {
    it('should return ok status', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/health' });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.status).toBe('ok');
      expect(body.timestamp).toBeDefined();
    });
  });

  // ── Agents ─────────────────────────────────────────────────────────────

  describe('GET /api/agents', () => {
    it('should return empty array when no agents exist', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/api/agents' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });

    it('should return all agent statuses', async () => {
      ensureSession(db, 'a1');
      ensureSession(db, 'a2');
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a1' }));
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a2', status: 'idle' }));

      const response = await fastify.inject({ method: 'GET', url: '/api/agents' });
      expect(response.statusCode).toBe(200);
      const agents = response.json();
      expect(agents).toHaveLength(2);
    });
  });

  // ── Sessions ───────────────────────────────────────────────────────────

  describe('GET /api/sessions', () => {
    it('should return empty array when no sessions exist', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/api/sessions' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });

    it('should return all sessions', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      sessionRepository.upsertSession(db, makeSession({ session_id: 's2' }));

      const response = await fastify.inject({ method: 'GET', url: '/api/sessions' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });

    it('should filter sessions by status', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1', status: 'active' }));
      sessionRepository.upsertSession(db, makeSession({ session_id: 's2', status: 'closed' }));

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/sessions?status=active',
      });
      expect(response.statusCode).toBe(200);
      const sessions = response.json();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].session_id).toBe('s1');
    });

    it('should filter sessions by projectPath', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1', project_path: '/proj/a' }));
      sessionRepository.upsertSession(db, makeSession({ session_id: 's2', project_path: '/proj/b' }));

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/sessions?projectPath=/proj/a',
      });
      expect(response.statusCode).toBe(200);
      const sessions = response.json();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].project_path).toBe('/proj/a');
    });
  });

  // ── Session events ─────────────────────────────────────────────────────

  describe('GET /api/sessions/:sessionId/events', () => {
    it('should return events for a session', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e2' }));

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/sessions/s1/events',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });

    it('should return empty array for unknown session', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/api/sessions/unknown/events',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });

    it('should filter events by type', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e1', event_type: 'assistant' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e2', event_type: 'tool_use' }));

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/sessions/s1/events?eventType=tool_use',
      });
      expect(response.statusCode).toBe(200);
      const events = response.json();
      expect(events).toHaveLength(1);
      expect(events[0].event_type).toBe('tool_use');
    });

    it('should respect limit and offset', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      for (let i = 0; i < 5; i++) {
        eventRepository.insertEvent(db, makeEvent({
          session_id: 's1',
          uuid: `e${i}`,
          timestamp: `2024-01-01T00:0${i}:00Z`,
        }));
      }

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/sessions/s1/events?limit=2&offset=1',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });
  });

  // ── Recent events ──────────────────────────────────────────────────────

  describe('GET /api/events/recent', () => {
    it('should return recent events with default limit', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      for (let i = 0; i < 3; i++) {
        eventRepository.insertEvent(db, makeEvent({
          session_id: 's1',
          uuid: `e${i}`,
          timestamp: `2024-01-01T00:0${i}:00Z`,
        }));
      }

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/events/recent',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(3);
    });

    it('should respect custom limit', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      for (let i = 0; i < 5; i++) {
        eventRepository.insertEvent(db, makeEvent({
          session_id: 's1',
          uuid: `e${i}`,
          timestamp: `2024-01-01T00:0${i}:00Z`,
        }));
      }

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/events/recent?limit=2',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });
  });

  // ── Search events ──────────────────────────────────────────────────────

  describe('GET /api/events/search', () => {
    it('should return empty array when no query provided', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/api/events/search',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });

    it('should find events matching query', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({
        session_id: 's1',
        uuid: 'e1',
        content_text: 'Implementing authentication',
      }));
      eventRepository.insertEvent(db, makeEvent({
        session_id: 's1',
        uuid: 'e2',
        content_text: 'Adding unit tests',
      }));

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/events/search?q=authentication',
      });
      expect(response.statusCode).toBe(200);
      const events = response.json();
      expect(events).toHaveLength(1);
      expect(events[0].content_text).toContain('authentication');
    });

    it('should return empty when query has no matches', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e1' }));

      const response = await fastify.inject({
        method: 'GET',
        url: '/api/events/search?q=nonexistent-xyz',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });
  });
});
