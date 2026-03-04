import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createServer } from '../../src/server.js';
import { agentStatusRepository } from '../../src/db/repositories/agent-status.js';
import { sessionRepository } from '../../src/db/repositories/sessions.js';
import { eventRepository } from '../../src/db/repositories/events.js';
import type { AgentStatusRow } from '../../src/db/repositories/agent-status.js';
import type { SessionRow } from '../../src/db/repositories/sessions.js';
import type { EventRow } from '../../src/db/repositories/events.js';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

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

function ensureSession(db: Database, sessionId: string): void {
  sessionRepository.upsertSession(
    db,
    makeSession({
      session_id: sessionId,
      jsonl_path: `/tmp/${sessionId}.jsonl`,
    }),
  );
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('Dashboard routes', () => {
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

  // ── Full pages ────────────────────────────────────────────────────────

  describe('GET / (Status Board)', () => {
    it('should return 200 with HTML containing Status Board', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Status Board');
      expect(response.body).toContain('<!DOCTYPE html>');
      expect(response.body).toContain('htmx.org');
    });

    it('should show agent stats in the page', async () => {
      ensureSession(db, 'a1');
      ensureSession(db, 'a2');
      agentStatusRepository.upsertAgentStatus(
        db,
        makeAgentStatus({ session_id: 'a1', status: 'active' }),
      );
      agentStatusRepository.upsertAgentStatus(
        db,
        makeAgentStatus({ session_id: 'a2', status: 'idle' }),
      );

      const response = await fastify.inject({ method: 'GET', url: '/' });
      expect(response.statusCode).toBe(200);
      // Should show total, active, idle counts in the stats
      expect(response.body).toContain('Total Agents');
      expect(response.body).toContain('Active');
      expect(response.body).toContain('Idle');
    });
  });

  describe('GET /sessions', () => {
    it('should return 200 with HTML', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/sessions' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Sessions');
      expect(response.body).toContain('<!DOCTYPE html>');
    });

    it('should include the session table headers', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/sessions' });
      expect(response.body).toContain('Project');
      expect(response.body).toContain('Branch');
      expect(response.body).toContain('Status');
    });
  });

  describe('GET /sessions/:sessionId', () => {
    it('should return 200 with session details when session exists', async () => {
      ensureSession(db, 'sess-detail');
      eventRepository.insertEvent(
        db,
        makeEvent({ session_id: 'sess-detail', uuid: 'e1', content_text: 'Test event content' }),
      );

      const response = await fastify.inject({ method: 'GET', url: '/sessions/sess-detail' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('sess-detail');
      expect(response.body).toContain('Test event content');
    });

    it('should return 404 when session does not exist', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/sessions/nonexistent' });
      expect(response.statusCode).toBe(404);
      expect(response.body).toContain('Session Not Found');
    });
  });

  describe('GET /search', () => {
    it('should return 200 with HTML', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/search' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Search');
      expect(response.body).toContain('<!DOCTYPE html>');
    });

    it('should contain the search input', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/search' });
      expect(response.body).toContain('hx-get="/partials/search"');
    });
  });

  // ── HTMX partial endpoints ─────────────────────────────────────────────

  describe('GET /partials/agents', () => {
    it('should return HTML fragment (no doctype)', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/partials/agents' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).not.toContain('<!DOCTYPE html>');
    });

    it('should return "No agents found" when empty', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/partials/agents' });
      expect(response.body).toContain('No agents found');
    });

    it('should render agent cards when agents exist', async () => {
      ensureSession(db, 'a1');
      agentStatusRepository.upsertAgentStatus(
        db,
        makeAgentStatus({ session_id: 'a1', slug: 'test-agent', status: 'active' }),
      );

      const response = await fastify.inject({ method: 'GET', url: '/partials/agents' });
      expect(response.body).toContain('test-agent');
      expect(response.body).toContain('badge-active');
    });
  });

  describe('GET /partials/sessions', () => {
    it('should return HTML fragment', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/partials/sessions' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).not.toContain('<!DOCTYPE html>');
    });

    it('should render session rows when sessions exist', async () => {
      ensureSession(db, 'sess-partial');

      const response = await fastify.inject({ method: 'GET', url: '/partials/sessions' });
      expect(response.body).toContain('sess-partial');
    });
  });

  describe('GET /partials/events/:sessionId', () => {
    it('should return HTML fragment with events', async () => {
      ensureSession(db, 'sess-ev');
      eventRepository.insertEvent(
        db,
        makeEvent({ session_id: 'sess-ev', uuid: 'e1', content_text: 'Partial event content' }),
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/partials/events/sess-ev',
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Partial event content');
      expect(response.body).not.toContain('<!DOCTYPE html>');
    });

    it('should return "No events found" for session with no events', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/partials/events/nonexistent',
      });
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain('No events found');
    });
  });

  describe('GET /partials/search', () => {
    it('should return prompt when no query provided', async () => {
      const response = await fastify.inject({ method: 'GET', url: '/partials/search' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Type to search');
    });

    it('should return matching events for a query', async () => {
      ensureSession(db, 'sess-search');
      eventRepository.insertEvent(
        db,
        makeEvent({
          session_id: 'sess-search',
          uuid: 'e1',
          content_text: 'Implementing authentication',
        }),
      );
      eventRepository.insertEvent(
        db,
        makeEvent({
          session_id: 'sess-search',
          uuid: 'e2',
          content_text: 'Adding unit tests',
        }),
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/partials/search?q=authentication',
      });
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain('authentication');
      expect(response.body).toContain('1 result(s)');
    });

    it('should return "No results" for unmatched query', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/partials/search?q=nonexistent-xyz',
      });
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain('No results');
    });
  });

  // ── XSS prevention ─────────────────────────────────────────────────────

  describe('XSS prevention', () => {
    it('should escape HTML in agent slugs', async () => {
      ensureSession(db, 'xss-agent');
      agentStatusRepository.upsertAgentStatus(
        db,
        makeAgentStatus({
          session_id: 'xss-agent',
          slug: '<script>alert("xss")</script>',
        }),
      );

      const response = await fastify.inject({ method: 'GET', url: '/partials/agents' });
      expect(response.body).not.toContain('<script>alert("xss")</script>');
      expect(response.body).toContain('&lt;script&gt;');
    });

    it('should escape HTML in search results', async () => {
      ensureSession(db, 'xss-search');
      eventRepository.insertEvent(
        db,
        makeEvent({
          session_id: 'xss-search',
          uuid: 'xss-1',
          content_text: '<img src=x onerror=alert(1)>',
        }),
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/partials/search?q=onerror',
      });
      expect(response.body).not.toContain('<img src=x');
      expect(response.body).toContain('&lt;img');
    });
  });
});
