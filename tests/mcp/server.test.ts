import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { agentStatusRepository } from '../../src/db/repositories/agent-status.js';
import { sessionRepository } from '../../src/db/repositories/sessions.js';
import { eventRepository } from '../../src/db/repositories/events.js';
import type { AgentStatusRow } from '../../src/db/repositories/agent-status.js';
import type { SessionRow } from '../../src/db/repositories/sessions.js';
import type { EventRow } from '../../src/db/repositories/events.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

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

/**
 * Helper: insert a session row to satisfy agent_status FK constraint.
 * The agent_status table references sessions(session_id).
 */
function ensureSession(db: Database, sessionId: string): void {
  sessionRepository.upsertSession(db, makeSession({
    session_id: sessionId,
    jsonl_path: `/tmp/${sessionId}.jsonl`,
  }));
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('MCP Server tools', () => {
  let db: Database;
  let client: Client;

  beforeEach(async () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);

    const mcpServer = createMcpServer(db);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    client = new Client({ name: 'test-client', version: '1.0.0' });

    await mcpServer.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(() => {
    db.close();
  });

  describe('get_agent_status', () => {
    it('should return empty array when no agents exist', async () => {
      const result = await client.callTool({ name: 'get_agent_status', arguments: {} });
      const content = result.content as Array<{ type: string; text: string }>;
      expect(content).toHaveLength(1);
      expect(content[0].type).toBe('text');
      expect(JSON.parse(content[0].text)).toEqual([]);
    });

    it('should return all agents when no filter provided', async () => {
      ensureSession(db, 'a1');
      ensureSession(db, 'a2');
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a1', status: 'active' }));
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a2', status: 'idle' }));

      const result = await client.callTool({ name: 'get_agent_status', arguments: {} });
      const content = result.content as Array<{ type: string; text: string }>;
      const agents = JSON.parse(content[0].text);
      expect(agents).toHaveLength(2);
    });

    it('should filter agents by status', async () => {
      ensureSession(db, 'a1');
      ensureSession(db, 'a2');
      ensureSession(db, 'a3');
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a1', status: 'active' }));
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a2', status: 'idle' }));
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({ session_id: 'a3', status: 'active' }));

      const result = await client.callTool({ name: 'get_agent_status', arguments: { status: 'active' } });
      const content = result.content as Array<{ type: string; text: string }>;
      const agents = JSON.parse(content[0].text);
      expect(agents).toHaveLength(2);
      expect(agents.every((a: AgentStatusRow) => a.status === 'active')).toBe(true);
    });
  });

  describe('list_sessions', () => {
    it('should return empty array when no sessions exist', async () => {
      const result = await client.callTool({ name: 'list_sessions', arguments: {} });
      const content = result.content as Array<{ type: string; text: string }>;
      expect(JSON.parse(content[0].text)).toEqual([]);
    });

    it('should return all sessions', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      sessionRepository.upsertSession(db, makeSession({ session_id: 's2' }));

      const result = await client.callTool({ name: 'list_sessions', arguments: {} });
      const content = result.content as Array<{ type: string; text: string }>;
      const sessions = JSON.parse(content[0].text);
      expect(sessions).toHaveLength(2);
    });

    it('should filter sessions by status', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1', status: 'active' }));
      sessionRepository.upsertSession(db, makeSession({ session_id: 's2', status: 'closed' }));

      const result = await client.callTool({ name: 'list_sessions', arguments: { status: 'active' } });
      const content = result.content as Array<{ type: string; text: string }>;
      const sessions = JSON.parse(content[0].text);
      expect(sessions).toHaveLength(1);
      expect(sessions[0].session_id).toBe('s1');
    });

    it('should filter sessions by projectPath', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1', project_path: '/proj/a' }));
      sessionRepository.upsertSession(db, makeSession({ session_id: 's2', project_path: '/proj/b' }));

      const result = await client.callTool({ name: 'list_sessions', arguments: { projectPath: '/proj/a' } });
      const content = result.content as Array<{ type: string; text: string }>;
      const sessions = JSON.parse(content[0].text);
      expect(sessions).toHaveLength(1);
      expect(sessions[0].project_path).toBe('/proj/a');
    });
  });

  describe('get_session_events', () => {
    it('should return events for a session', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e2' }));

      const result = await client.callTool({
        name: 'get_session_events',
        arguments: { sessionId: 's1' },
      });
      const content = result.content as Array<{ type: string; text: string }>;
      const events = JSON.parse(content[0].text);
      expect(events).toHaveLength(2);
    });

    it('should filter events by type', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e1', event_type: 'assistant' }));
      eventRepository.insertEvent(db, makeEvent({ session_id: 's1', uuid: 'e2', event_type: 'tool_use' }));

      const result = await client.callTool({
        name: 'get_session_events',
        arguments: { sessionId: 's1', eventType: 'assistant' },
      });
      const content = result.content as Array<{ type: string; text: string }>;
      const events = JSON.parse(content[0].text);
      expect(events).toHaveLength(1);
      expect(events[0].event_type).toBe('assistant');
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

      const result = await client.callTool({
        name: 'get_session_events',
        arguments: { sessionId: 's1', limit: 2, offset: 1 },
      });
      const content = result.content as Array<{ type: string; text: string }>;
      const events = JSON.parse(content[0].text);
      expect(events).toHaveLength(2);
    });
  });

  describe('search_events', () => {
    it('should find events matching query text', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      eventRepository.insertEvent(db, makeEvent({
        session_id: 's1',
        uuid: 'e1',
        content_text: 'Implementing the authentication module',
      }));
      eventRepository.insertEvent(db, makeEvent({
        session_id: 's1',
        uuid: 'e2',
        content_text: 'Adding unit tests',
      }));

      const result = await client.callTool({
        name: 'search_events',
        arguments: { query: 'authentication' },
      });
      const content = result.content as Array<{ type: string; text: string }>;
      const events = JSON.parse(content[0].text);
      expect(events).toHaveLength(1);
      expect(events[0].content_text).toContain('authentication');
    });

    it('should return empty when no matches', async () => {
      const result = await client.callTool({
        name: 'search_events',
        arguments: { query: 'nonexistent-text-xyz' },
      });
      const content = result.content as Array<{ type: string; text: string }>;
      expect(JSON.parse(content[0].text)).toEqual([]);
    });
  });

  describe('get_recent_activity', () => {
    it('should return recent events with default limit', async () => {
      sessionRepository.upsertSession(db, makeSession({ session_id: 's1' }));
      for (let i = 0; i < 3; i++) {
        eventRepository.insertEvent(db, makeEvent({
          session_id: 's1',
          uuid: `e${i}`,
          timestamp: `2024-01-01T00:0${i}:00Z`,
        }));
      }

      const result = await client.callTool({
        name: 'get_recent_activity',
        arguments: {},
      });
      const content = result.content as Array<{ type: string; text: string }>;
      const events = JSON.parse(content[0].text);
      expect(events).toHaveLength(3);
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

      const result = await client.callTool({
        name: 'get_recent_activity',
        arguments: { limit: 2 },
      });
      const content = result.content as Array<{ type: string; text: string }>;
      const events = JSON.parse(content[0].text);
      expect(events).toHaveLength(2);
    });
  });

  describe('agent-status-board resource', () => {
    it('should return formatted status board when agents exist', async () => {
      ensureSession(db, 'a1');
      agentStatusRepository.upsertAgentStatus(db, makeAgentStatus({
        session_id: 'a1',
        slug: 'builder-agent',
        status: 'active',
        current_task: 'Building feature',
        git_branch: 'feature/build',
      }));

      const result = await client.readResource({ uri: 'brain://status-board' });
      expect(result.contents).toHaveLength(1);
      const text = result.contents[0].text as string;
      expect(text).toContain('Agent Status Board');
      expect(text).toContain('[ACTIVE] builder-agent');
      expect(text).toContain('Task: Building feature');
      expect(text).toContain('Branch: feature/build');
    });

    it('should indicate when no agents are tracked', async () => {
      const result = await client.readResource({ uri: 'brain://status-board' });
      const text = result.contents[0].text as string;
      expect(text).toContain('No agents currently tracked');
    });
  });
});
