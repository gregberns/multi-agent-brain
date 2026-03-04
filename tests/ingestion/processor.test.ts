import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import {
  IngestionProcessor,
  parsedEventToEventRow,
  statusUpdateToAgentStatusRow,
} from '../../src/ingestion/processor.js';
import { parseLine } from '../../src/ingestion/parser.js';
import type { ParsedEvent } from '../../src/ingestion/parser.js';
import type { AgentStatusUpdate } from '../../src/ingestion/status.js';
import { sessionRepository } from '../../src/db/repositories/sessions.js';
import { eventRepository } from '../../src/db/repositories/events.js';
import { agentStatusRepository } from '../../src/db/repositories/agent-status.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

const SESSION_ID = '4421328f-737f-4ac0-aada-21cd78077440';

// ── Sample JSONL lines for testing ──────────────────────────────────────────

const userLine = JSON.stringify({
  parentUuid: null,
  cwd: '/Users/greg/github/multi-agent-brain',
  sessionId: SESSION_ID,
  version: '2.1.66',
  gitBranch: 'HEAD',
  type: 'user',
  message: { role: 'user', content: 'Hello, I need help with my project.' },
  uuid: 'user-001',
  timestamp: '2026-03-04T09:22:44.000Z',
});

const assistantLine = JSON.stringify({
  parentUuid: 'user-001',
  sessionId: SESSION_ID,
  version: '2.1.66',
  gitBranch: 'HEAD',
  message: {
    model: 'claude-opus-4-6',
    id: 'msg_01',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: "I'll help you with that." }],
    stop_reason: null,
    usage: {
      input_tokens: 100,
      output_tokens: 50,
    },
  },
  requestId: 'req_001',
  type: 'assistant',
  uuid: 'asst-001',
  timestamp: '2026-03-04T09:22:45.000Z',
});

const toolUseLine = JSON.stringify({
  parentUuid: 'asst-001',
  sessionId: SESSION_ID,
  version: '2.1.66',
  gitBranch: 'HEAD',
  message: {
    model: 'claude-opus-4-6',
    id: 'msg_01',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'tool_use', id: 'toolu_01', name: 'Read', input: { file_path: '/some/file.ts' } }],
    stop_reason: null,
    usage: { input_tokens: 150, output_tokens: 30 },
  },
  requestId: 'req_001',
  type: 'assistant',
  uuid: 'asst-002',
  timestamp: '2026-03-04T09:22:46.000Z',
  slug: 'cheeky-waddling-spark',
});

const systemCloseLine = JSON.stringify({
  parentUuid: 'asst-002',
  sessionId: SESSION_ID,
  type: 'system',
  subtype: 'turn_duration',
  durationMs: 175640,
  timestamp: '2026-03-04T09:25:00.000Z',
  uuid: 'sys-001',
  isMeta: false,
});

// ── Conversion function tests ───────────────────────────────────────────────

describe('parsedEventToEventRow', () => {
  it('should convert a ParsedEvent to an EventRow', () => {
    const event: ParsedEvent = {
      type: 'user',
      uuid: 'user-001',
      sessionId: SESSION_ID,
      parentUuid: null,
      timestamp: '2026-03-04T09:22:44.000Z',
      contentText: 'Hello',
      model: null,
      toolName: null,
      tokenInput: null,
      tokenOutput: null,
      slug: null,
      cwd: '/Users/greg/github/multi-agent-brain',
      gitBranch: 'main',
      version: '2.1.66',
      raw: { type: 'user', message: { content: 'Hello' } },
    };

    const row = parsedEventToEventRow(event);

    expect(row.session_id).toBe(SESSION_ID);
    expect(row.event_type).toBe('user');
    expect(row.uuid).toBe('user-001');
    expect(row.parent_uuid).toBeNull();
    expect(row.timestamp).toBe('2026-03-04T09:22:44.000Z');
    expect(row.model).toBeNull();
    expect(row.content_text).toBe('Hello');
    expect(row.tool_name).toBeNull();
    expect(row.token_input).toBeNull();
    expect(row.token_output).toBeNull();
    expect(row.raw).toBe(JSON.stringify({ type: 'user', message: { content: 'Hello' } }));
  });

  it('should convert an assistant event with tokens', () => {
    const event: ParsedEvent = {
      type: 'assistant',
      uuid: 'asst-001',
      sessionId: SESSION_ID,
      parentUuid: 'user-001',
      timestamp: '2026-03-04T09:22:45.000Z',
      contentText: "I'll help you.",
      model: 'claude-opus-4-6',
      toolName: 'Read',
      tokenInput: 100,
      tokenOutput: 50,
      slug: null,
      cwd: null,
      gitBranch: null,
      version: null,
      raw: { type: 'assistant' },
    };

    const row = parsedEventToEventRow(event);

    expect(row.model).toBe('claude-opus-4-6');
    expect(row.tool_name).toBe('Read');
    expect(row.token_input).toBe(100);
    expect(row.token_output).toBe(50);
  });
});

describe('statusUpdateToAgentStatusRow', () => {
  it('should convert an AgentStatusUpdate to an AgentStatusRow', () => {
    const update: AgentStatusUpdate = {
      sessionId: SESSION_ID,
      projectPath: '/Users/greg/github/multi-agent-brain',
      status: 'active',
      lastActivity: '2026-03-04T09:22:45.000Z',
      currentTask: 'Read',
      model: 'claude-opus-4-6',
      slug: 'cheeky-waddling-spark',
      gitBranch: 'main',
      totalInputTokens: 250,
      totalOutputTokens: 80,
    };

    const row = statusUpdateToAgentStatusRow(update);

    expect(row.session_id).toBe(SESSION_ID);
    expect(row.project_path).toBe('/Users/greg/github/multi-agent-brain');
    expect(row.status).toBe('active');
    expect(row.last_activity).toBe('2026-03-04T09:22:45.000Z');
    expect(row.current_task).toBe('Read');
    expect(row.model).toBe('claude-opus-4-6');
    expect(row.slug).toBe('cheeky-waddling-spark');
    expect(row.git_branch).toBe('main');
    expect(row.total_input_tokens).toBe(250);
    expect(row.total_output_tokens).toBe(80);
  });

  it('should handle null optional fields', () => {
    const update: AgentStatusUpdate = {
      sessionId: SESSION_ID,
      projectPath: '',
      status: 'idle',
      lastActivity: '2026-03-04T09:22:45.000Z',
      currentTask: null,
      model: null,
      slug: null,
      gitBranch: null,
      totalInputTokens: 0,
      totalOutputTokens: 0,
    };

    const row = statusUpdateToAgentStatusRow(update);

    expect(row.current_task).toBeNull();
    expect(row.model).toBeNull();
    expect(row.slug).toBeNull();
    expect(row.git_branch).toBeNull();
    expect(row.total_input_tokens).toBe(0);
    expect(row.total_output_tokens).toBe(0);
  });
});

// ── IngestionProcessor integration tests ────────────────────────────────────

describe('IngestionProcessor', () => {
  let db: Database;
  let processor: IngestionProcessor;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    processor = new IngestionProcessor({ db, claudeDir: '/tmp/fake-claude' });
  });

  afterEach(() => {
    db?.close();
  });

  describe('handleNewFile', () => {
    it('should create a session record in the database', async () => {
      await processor.handleNewFile('/tmp/fake-claude/projects/test/abc-123.jsonl', 'abc-123');

      const session = sessionRepository.getSession(db, 'abc-123');
      expect(session).toBeDefined();
      expect(session!.session_id).toBe('abc-123');
      expect(session!.jsonl_path).toBe('/tmp/fake-claude/projects/test/abc-123.jsonl');
      expect(session!.status).toBe('active');
      expect(session!.event_count).toBe(0);
    });

    it('should not fail when called twice for the same file', async () => {
      const filePath = '/tmp/fake-claude/projects/test/abc-123.jsonl';
      await processor.handleNewFile(filePath, 'abc-123');
      await processor.handleNewFile(filePath, 'abc-123');

      const session = sessionRepository.getSession(db, 'abc-123');
      expect(session).toBeDefined();
    });
  });

  describe('handleNewLines', () => {
    it('should parse lines, insert events, and update session', async () => {
      // Create the session first
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);

      // Feed it lines
      await processor.handleNewLines('/tmp/test.jsonl', [userLine, assistantLine], SESSION_ID);

      // Verify events were inserted
      const events = eventRepository.getEventsBySession(db, SESSION_ID);
      expect(events).toHaveLength(2);
      expect(events[0].event_type).toBe('user');
      expect(events[0].uuid).toBe('user-001');
      expect(events[1].event_type).toBe('assistant');
      expect(events[1].uuid).toBe('asst-001');
    });

    it('should update session metadata from event data', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines('/tmp/test.jsonl', [userLine], SESSION_ID);

      const session = sessionRepository.getSession(db, SESSION_ID);
      expect(session).toBeDefined();
      expect(session!.cwd).toBe('/Users/greg/github/multi-agent-brain');
      expect(session!.project_path).toBe('/Users/greg/github/multi-agent-brain');
      expect(session!.git_branch).toBe('HEAD');
      expect(session!.version).toBe('2.1.66');
      expect(session!.event_count).toBe(1);
      expect(session!.last_event_at).toBe('2026-03-04T09:22:44.000Z');
    });

    it('should track agent status through the status tracker', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines(
        '/tmp/test.jsonl',
        [userLine, assistantLine, toolUseLine],
        SESSION_ID,
      );

      // Check in-memory status tracker
      const status = processor.getStatusTracker().getStatus(SESSION_ID);
      expect(status).toBeDefined();
      expect(status!.status).toBe('active');
      expect(status!.model).toBe('claude-opus-4-6');
      expect(status!.currentTask).toBe('Read');
      expect(status!.slug).toBe('cheeky-waddling-spark');
      expect(status!.totalInputTokens).toBe(250);
      expect(status!.totalOutputTokens).toBe(80);
    });

    it('should persist agent status to the database', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines(
        '/tmp/test.jsonl',
        [userLine, assistantLine],
        SESSION_ID,
      );

      const agentStatus = agentStatusRepository.getAgentStatus(db, SESSION_ID);
      expect(agentStatus).toBeDefined();
      expect(agentStatus!.status).toBe('active');
      expect(agentStatus!.model).toBe('claude-opus-4-6');
      expect(agentStatus!.project_path).toBe('/Users/greg/github/multi-agent-brain');
      expect(agentStatus!.total_input_tokens).toBe(100);
      expect(agentStatus!.total_output_tokens).toBe(50);
    });

    it('should accumulate event_count across multiple batches', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);

      await processor.handleNewLines('/tmp/test.jsonl', [userLine], SESSION_ID);
      let session = sessionRepository.getSession(db, SESSION_ID);
      expect(session!.event_count).toBe(1);

      await processor.handleNewLines('/tmp/test.jsonl', [assistantLine, toolUseLine], SESSION_ID);
      session = sessionRepository.getSession(db, SESSION_ID);
      expect(session!.event_count).toBe(3);
    });

    it('should handle empty or unparseable lines gracefully', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines(
        '/tmp/test.jsonl',
        ['', 'not valid json', '   '],
        SESSION_ID,
      );

      // No events should be inserted
      const events = eventRepository.getEventsBySession(db, SESSION_ID);
      expect(events).toHaveLength(0);

      // Session event count should not change
      const session = sessionRepository.getSession(db, SESSION_ID);
      expect(session!.event_count).toBe(0);
    });

    it('should handle idempotent event insertion (duplicate uuids ignored)', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);

      // Insert the same lines twice
      await processor.handleNewLines('/tmp/test.jsonl', [userLine, assistantLine], SESSION_ID);
      await processor.handleNewLines('/tmp/test.jsonl', [userLine, assistantLine], SESSION_ID);

      // Events table uses INSERT OR IGNORE, so duplicates are silently skipped
      const events = eventRepository.getEventsBySession(db, SESSION_ID);
      expect(events).toHaveLength(2);
    });

    it('should update session status to closed on system turn_duration', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines(
        '/tmp/test.jsonl',
        [userLine, assistantLine, systemCloseLine],
        SESSION_ID,
      );

      const session = sessionRepository.getSession(db, SESSION_ID);
      expect(session!.status).toBe('closed');

      const status = processor.getStatusTracker().getStatus(SESSION_ID);
      expect(status!.status).toBe('closed');
    });

    it('should update slug on session from events', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines('/tmp/test.jsonl', [toolUseLine], SESSION_ID);

      const session = sessionRepository.getSession(db, SESSION_ID);
      expect(session!.slug).toBe('cheeky-waddling-spark');
    });
  });

  describe('handleIdleCheck', () => {
    it('should transition active agents to idle after threshold', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);

      // Process a line with a timestamp in the past
      const oldUserLine = JSON.stringify({
        parentUuid: null,
        cwd: '/Users/greg/project',
        sessionId: SESSION_ID,
        version: '2.1.66',
        gitBranch: 'main',
        type: 'user',
        message: { role: 'user', content: 'Old message' },
        uuid: 'user-old',
        timestamp: '2026-03-04T08:00:00.000Z',
      });

      await processor.handleNewLines('/tmp/test.jsonl', [oldUserLine], SESSION_ID);

      // The status tracker now has the session with an old timestamp.
      // Manually call checkForIdleAgents with a "now" far in the future.
      const farFuture = new Date('2026-03-04T08:10:00.000Z').getTime();
      const updates = processor.getStatusTracker().checkForIdleAgents(60_000, 300_000, farFuture);

      // Should have found the idle/closed agent
      expect(updates.length).toBeGreaterThan(0);

      // Persist the changes
      processor.handleIdleCheck();
    });

    it('should persist idle status changes to the database', async () => {
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);

      const oldUserLine = JSON.stringify({
        parentUuid: null,
        cwd: '/Users/greg/project',
        sessionId: SESSION_ID,
        version: '2.1.66',
        gitBranch: 'main',
        type: 'user',
        message: { role: 'user', content: 'Old message' },
        uuid: 'user-idle-test',
        timestamp: '2020-01-01T00:00:00.000Z',
      });

      await processor.handleNewLines('/tmp/test.jsonl', [oldUserLine], SESSION_ID);

      // Call handleIdleCheck - the default thresholds and Date.now() should
      // mark this session as closed (timestamp is years old)
      processor.handleIdleCheck();

      const agentStatus = agentStatusRepository.getAgentStatus(db, SESSION_ID);
      expect(agentStatus).toBeDefined();
      expect(agentStatus!.status).toBe('closed');

      const session = sessionRepository.getSession(db, SESSION_ID);
      expect(session!.status).toBe('closed');
    });
  });

  describe('getStatusTracker', () => {
    it('should return the status tracker instance', () => {
      const tracker = processor.getStatusTracker();
      expect(tracker).toBeDefined();
      expect(tracker.getAllStatuses()).toEqual([]);
    });
  });

  describe('full pipeline integration', () => {
    it('should process a complete conversation through the entire pipeline', async () => {
      // Simulate the watcher discovering a new file and feeding lines
      await processor.handleNewFile('/tmp/test.jsonl', SESSION_ID);
      await processor.handleNewLines(
        '/tmp/test.jsonl',
        [userLine, assistantLine, toolUseLine, systemCloseLine],
        SESSION_ID,
      );

      // Verify events
      const events = eventRepository.getEventsBySession(db, SESSION_ID);
      expect(events).toHaveLength(4);
      expect(events[0].event_type).toBe('user');
      expect(events[0].content_text).toBe('Hello, I need help with my project.');
      expect(events[1].event_type).toBe('assistant');
      expect(events[1].model).toBe('claude-opus-4-6');
      expect(events[2].event_type).toBe('assistant');
      expect(events[2].tool_name).toBe('Read');
      expect(events[3].event_type).toBe('system');
      expect(events[3].content_text).toBe('system: turn_duration');

      // Verify session
      const session = sessionRepository.getSession(db, SESSION_ID);
      expect(session).toBeDefined();
      expect(session!.event_count).toBe(4);
      expect(session!.cwd).toBe('/Users/greg/github/multi-agent-brain');
      expect(session!.slug).toBe('cheeky-waddling-spark');
      expect(session!.version).toBe('2.1.66');
      expect(session!.git_branch).toBe('HEAD');
      expect(session!.status).toBe('closed');

      // Verify agent status
      const agentStatus = agentStatusRepository.getAgentStatus(db, SESSION_ID);
      expect(agentStatus).toBeDefined();
      expect(agentStatus!.status).toBe('closed');
      expect(agentStatus!.total_input_tokens).toBe(250);
      expect(agentStatus!.total_output_tokens).toBe(80);
      expect(agentStatus!.model).toBe('claude-opus-4-6');
      expect(agentStatus!.slug).toBe('cheeky-waddling-spark');

      // Verify in-memory tracker
      const tracker = processor.getStatusTracker();
      const status = tracker.getStatus(SESSION_ID);
      expect(status).toBeDefined();
      expect(status!.status).toBe('closed');
      expect(status!.totalInputTokens).toBe(250);
      expect(status!.totalOutputTokens).toBe(80);
    });

    it('should handle multiple sessions independently', async () => {
      const sessionA = 'session-aaa';
      const sessionB = 'session-bbb';

      const lineA = JSON.stringify({
        parentUuid: null,
        cwd: '/project-a',
        sessionId: sessionA,
        type: 'user',
        message: { role: 'user', content: 'Message A' },
        uuid: 'uuid-a1',
        timestamp: '2026-03-04T09:00:00.000Z',
      });

      const lineB = JSON.stringify({
        parentUuid: null,
        cwd: '/project-b',
        sessionId: sessionB,
        type: 'user',
        message: { role: 'user', content: 'Message B' },
        uuid: 'uuid-b1',
        timestamp: '2026-03-04T09:00:01.000Z',
      });

      await processor.handleNewFile('/tmp/a.jsonl', sessionA);
      await processor.handleNewFile('/tmp/b.jsonl', sessionB);
      await processor.handleNewLines('/tmp/a.jsonl', [lineA], sessionA);
      await processor.handleNewLines('/tmp/b.jsonl', [lineB], sessionB);

      // Verify each session has its own events
      const eventsA = eventRepository.getEventsBySession(db, sessionA);
      const eventsB = eventRepository.getEventsBySession(db, sessionB);
      expect(eventsA).toHaveLength(1);
      expect(eventsB).toHaveLength(1);
      expect(eventsA[0].content_text).toBe('Message A');
      expect(eventsB[0].content_text).toBe('Message B');

      // Verify sessions are independent
      const sessionARow = sessionRepository.getSession(db, sessionA);
      const sessionBRow = sessionRepository.getSession(db, sessionB);
      expect(sessionARow!.project_path).toBe('/project-a');
      expect(sessionBRow!.project_path).toBe('/project-b');

      // Verify tracker has both
      const tracker = processor.getStatusTracker();
      expect(tracker.getAllStatuses()).toHaveLength(2);
    });
  });
});
