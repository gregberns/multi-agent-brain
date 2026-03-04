import type { Database } from '../connection.js';

// ── Row shape (matches the events table) ─────────────────────────────────────

export interface EventRow {
  id?: number;
  session_id: string;
  event_type: string;
  uuid: string | null;
  parent_uuid: string | null;
  timestamp: string;
  model: string | null;
  content_text: string | null;
  tool_name: string | null;
  token_input: number | null;
  token_output: number | null;
  raw: string;
}

// ── Query options ────────────────────────────────────────────────────────────

export interface EventQueryOptions {
  eventType?: string;
  limit?: number;
  offset?: number;
}

// ── Repository interface ─────────────────────────────────────────────────────

export interface EventRepository {
  insertEvent(db: Database, event: EventRow): number | bigint;
  insertEvents(db: Database, events: EventRow[]): void;
  getEventsBySession(db: Database, sessionId: string, opts?: EventQueryOptions): EventRow[];
  getRecentEvents(db: Database, limit: number): EventRow[];
  searchEvents(db: Database, query: string): EventRow[];
  getEventCount(db: Database, sessionId: string): number;
}

// ── Implementation ───────────────────────────────────────────────────────────

const INSERT_SQL = `
  INSERT OR IGNORE INTO events (
    session_id, event_type, uuid, parent_uuid, timestamp,
    model, content_text, tool_name, token_input, token_output, raw
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

function eventParams(event: EventRow): unknown[] {
  return [
    event.session_id,
    event.event_type,
    event.uuid,
    event.parent_uuid,
    event.timestamp,
    event.model,
    event.content_text,
    event.tool_name,
    event.token_input,
    event.token_output,
    event.raw,
  ];
}

export const eventRepository: EventRepository = {
  insertEvent(db: Database, event: EventRow): number | bigint {
    const result = db.run(INSERT_SQL, eventParams(event));
    return result.lastInsertRowid;
  },

  insertEvents(db: Database, events: EventRow[]): void {
    db.transaction(() => {
      for (const event of events) {
        db.run(INSERT_SQL, eventParams(event));
      }
    });
  },

  getEventsBySession(db: Database, sessionId: string, opts?: EventQueryOptions): EventRow[] {
    const conditions: string[] = ['session_id = ?'];
    const params: unknown[] = [sessionId];

    if (opts?.eventType) {
      conditions.push('event_type = ?');
      params.push(opts.eventType);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const limit = opts?.limit ? `LIMIT ?` : '';
    const offset = opts?.offset ? `OFFSET ?` : '';

    if (opts?.limit) params.push(opts.limit);
    if (opts?.offset) params.push(opts.offset);

    return db.all<EventRow>(
      `SELECT * FROM events ${where} ORDER BY timestamp ASC ${limit} ${offset}`,
      params,
    );
  },

  getRecentEvents(db: Database, limit: number): EventRow[] {
    return db.all<EventRow>('SELECT * FROM events ORDER BY timestamp DESC LIMIT ?', [limit]);
  },

  searchEvents(db: Database, query: string): EventRow[] {
    return db.all<EventRow>(
      'SELECT * FROM events WHERE content_text LIKE ? ORDER BY timestamp DESC',
      [`%${query}%`],
    );
  },

  getEventCount(db: Database, sessionId: string): number {
    const row = db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM events WHERE session_id = ?',
      [sessionId],
    );
    return row?.count ?? 0;
  },
};
