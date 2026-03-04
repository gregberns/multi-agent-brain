import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../../src/db/connection.js';
import { runMigrations } from '../../../src/db/migrate.js';
import { sessionRepository } from '../../../src/db/repositories/sessions.js';
import { eventRepository, type EventRow } from '../../../src/db/repositories/events.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

/** Insert a parent session so foreign key constraints are satisfied. */
function insertTestSession(db: Database, sessionId: string = 'sess-001'): void {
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

function makeEvent(overrides: Partial<EventRow> = {}): EventRow {
  return {
    session_id: 'sess-001',
    event_type: 'user',
    uuid: 'uuid-001',
    parent_uuid: null,
    timestamp: '2024-01-01T00:00:00Z',
    model: null,
    content_text: 'Hello world',
    tool_name: null,
    token_input: null,
    token_output: null,
    raw: JSON.stringify({ type: 'user', message: 'Hello world' }),
    ...overrides,
  };
}

describe('Event repository', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    insertTestSession(db);
  });

  afterEach(() => {
    db.close();
  });

  it('should insert a single event', () => {
    const event = makeEvent();
    const rowid = eventRepository.insertEvent(db, event);
    expect(rowid).toBeTruthy();

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows).toHaveLength(1);
    expect(rows[0].event_type).toBe('user');
    expect(rows[0].content_text).toBe('Hello world');
    expect(rows[0].uuid).toBe('uuid-001');
  });

  it('should deduplicate events by uuid (INSERT OR IGNORE)', () => {
    const event = makeEvent();
    eventRepository.insertEvent(db, event);
    // Insert same uuid again
    eventRepository.insertEvent(db, event);

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows).toHaveLength(1);
  });

  it('should allow null uuid (multiple events with null uuid)', () => {
    eventRepository.insertEvent(db, makeEvent({ uuid: null, content_text: 'first' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: null, content_text: 'second' }));

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows).toHaveLength(2);
  });

  it('should batch insert events', () => {
    const events = [
      makeEvent({ uuid: 'uuid-001', timestamp: '2024-01-01T00:00:00Z' }),
      makeEvent({ uuid: 'uuid-002', timestamp: '2024-01-01T00:01:00Z' }),
      makeEvent({ uuid: 'uuid-003', timestamp: '2024-01-01T00:02:00Z' }),
    ];

    eventRepository.insertEvents(db, events);

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows).toHaveLength(3);
  });

  it('should batch insert with deduplication', () => {
    // Insert one first
    eventRepository.insertEvent(db, makeEvent({ uuid: 'uuid-001' }));

    // Batch insert with the same uuid plus new ones
    const events = [
      makeEvent({ uuid: 'uuid-001' }), // duplicate
      makeEvent({ uuid: 'uuid-002' }),
      makeEvent({ uuid: 'uuid-003' }),
    ];

    eventRepository.insertEvents(db, events);

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows).toHaveLength(3);
  });

  it('should filter events by type', () => {
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u1', event_type: 'user' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u2', event_type: 'assistant' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u3', event_type: 'user' }));

    const userEvents = eventRepository.getEventsBySession(db, 'sess-001', { eventType: 'user' });
    expect(userEvents).toHaveLength(2);
    expect(userEvents.every((e) => e.event_type === 'user')).toBe(true);
  });

  it('should paginate events with limit and offset', () => {
    for (let i = 0; i < 10; i++) {
      eventRepository.insertEvent(
        db,
        makeEvent({
          uuid: `uuid-${String(i).padStart(3, '0')}`,
          timestamp: `2024-01-01T00:${String(i).padStart(2, '0')}:00Z`,
        }),
      );
    }

    const page1 = eventRepository.getEventsBySession(db, 'sess-001', { limit: 3 });
    expect(page1).toHaveLength(3);

    const page2 = eventRepository.getEventsBySession(db, 'sess-001', { limit: 3, offset: 3 });
    expect(page2).toHaveLength(3);
    expect(page2[0].uuid).not.toBe(page1[0].uuid);

    const lastPage = eventRepository.getEventsBySession(db, 'sess-001', { limit: 3, offset: 9 });
    expect(lastPage).toHaveLength(1);
  });

  it('should get recent events across all sessions', () => {
    insertTestSession(db, 'sess-002');

    eventRepository.insertEvent(db, makeEvent({ uuid: 'u1', session_id: 'sess-001', timestamp: '2024-01-01T00:00:00Z' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u2', session_id: 'sess-002', timestamp: '2024-01-01T00:01:00Z' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u3', session_id: 'sess-001', timestamp: '2024-01-01T00:02:00Z' }));

    const recent = eventRepository.getRecentEvents(db, 2);
    expect(recent).toHaveLength(2);
    // Most recent first
    expect(recent[0].uuid).toBe('u3');
    expect(recent[1].uuid).toBe('u2');
  });

  it('should search events by content text', () => {
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u1', content_text: 'Fix the login bug' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u2', content_text: 'Add new feature' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u3', content_text: 'Another bug fix here' }));

    const results = eventRepository.searchEvents(db, 'bug');
    expect(results).toHaveLength(2);
    expect(results.every((e) => e.content_text?.includes('bug'))).toBe(true);
  });

  it('should return empty array for search with no matches', () => {
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u1', content_text: 'Hello world' }));

    const results = eventRepository.searchEvents(db, 'nonexistent');
    expect(results).toHaveLength(0);
  });

  it('should count events for a session', () => {
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u1' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u2' }));
    eventRepository.insertEvent(db, makeEvent({ uuid: 'u3' }));

    const count = eventRepository.getEventCount(db, 'sess-001');
    expect(count).toBe(3);
  });

  it('should return 0 count for session with no events', () => {
    const count = eventRepository.getEventCount(db, 'sess-001');
    expect(count).toBe(0);
  });

  it('should store and retrieve raw JSON data', () => {
    const rawData = { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] } };
    eventRepository.insertEvent(
      db,
      makeEvent({
        uuid: 'u1',
        event_type: 'assistant',
        raw: JSON.stringify(rawData),
      }),
    );

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows).toHaveLength(1);
    const parsed = JSON.parse(rows[0].raw);
    expect(parsed.type).toBe('assistant');
    expect(parsed.message.content[0].text).toBe('Hi');
  });

  it('should store token usage information', () => {
    eventRepository.insertEvent(
      db,
      makeEvent({
        uuid: 'u1',
        event_type: 'assistant',
        model: 'claude-3-opus',
        token_input: 1500,
        token_output: 500,
      }),
    );

    const rows = eventRepository.getEventsBySession(db, 'sess-001');
    expect(rows[0].model).toBe('claude-3-opus');
    expect(rows[0].token_input).toBe(1500);
    expect(rows[0].token_output).toBe(500);
  });
});
