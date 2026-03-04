import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { EmbeddingPipeline } from '../../src/embedding/pipeline.js';
import { embeddingRepository, deserializeEmbedding } from '../../src/embedding/repository.js';
import { sessionRepository } from '../../src/db/repositories/sessions.js';
import { eventRepository, type EventRow } from '../../src/db/repositories/events.js';
import type { EmbeddingClient, EmbeddingResult } from '../../src/embedding/client.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

// ── Mock client ──────────────────────────────────────────────────────────────

function createMockClient(): EmbeddingClient {
  let callCount = 0;

  return {
    embed: vi.fn(async (_text: string): Promise<EmbeddingResult> => {
      callCount++;
      return {
        embedding: [callCount * 0.1, callCount * 0.2, callCount * 0.3],
        tokenCount: 10,
      };
    }),
    embedBatch: vi.fn(async (texts: string[]): Promise<EmbeddingResult[]> => {
      return texts.map((_, i) => {
        callCount++;
        return {
          embedding: [callCount * 0.1, callCount * 0.2, callCount * 0.3],
          tokenCount: 10,
        };
      });
    }),
  } as unknown as EmbeddingClient;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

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
    uuid: null,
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

// ── Tests ────────────────────────────────────────────────────────────────────

describe('EmbeddingPipeline', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    insertTestSession(db);
  });

  afterEach(() => {
    db.close();
  });

  describe('embedAndStore', () => {
    it('should embed text and store it in the database', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      await pipeline.embedAndStore('Hello world', 'sess-001');

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all).toHaveLength(1);
      expect(all[0].content_text).toBe('Hello world');
      expect(all[0].session_id).toBe('sess-001');
      expect(all[0].embedding).toBeTruthy();
      expect(all[0].content_hash).toBeTruthy();
    });

    it('should skip embedding if content hash already exists', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      await pipeline.embedAndStore('Hello world', 'sess-001');
      await pipeline.embedAndStore('Hello world', 'sess-001');

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all).toHaveLength(1); // Only one row, not two

      // embedBatch should only be called once
      expect(client.embedBatch).toHaveBeenCalledTimes(1);
    });

    it('should store event_id when provided', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      eventRepository.insertEvent(db, makeEvent({ uuid: 'evt-1' }));
      const events = eventRepository.getEventsBySession(db, 'sess-001');
      const eventId = events[0].id!;

      await pipeline.embedAndStore('Hello world', 'sess-001', eventId);

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all[0].event_id).toBe(eventId);
    });

    it('should handle empty text gracefully', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      await pipeline.embedAndStore('', 'sess-001');

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all).toHaveLength(0);
      expect(client.embedBatch).not.toHaveBeenCalled();
    });

    it('should chunk long text and embed each chunk', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({
        db,
        client,
        chunkOptions: { maxChunkSize: 50, overlap: 0 },
      });

      // Create text that requires multiple chunks
      const text = 'This is a sentence. '.repeat(20); // 400 chars
      await pipeline.embedAndStore(text, 'sess-001');

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all.length).toBeGreaterThan(1);
      expect(client.embedBatch).toHaveBeenCalledTimes(1);
    });
  });

  describe('processUnembeddedEvents', () => {
    it('should process events that have not been embedded', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      // Insert events with content
      eventRepository.insertEvent(db, makeEvent({
        uuid: 'evt-1',
        content_text: 'First event content',
      }));
      eventRepository.insertEvent(db, makeEvent({
        uuid: 'evt-2',
        content_text: 'Second event content',
      }));

      const processed = await pipeline.processUnembeddedEvents();

      expect(processed).toBe(2);

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all).toHaveLength(2);
    });

    it('should skip events with null content_text', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      eventRepository.insertEvent(db, makeEvent({
        uuid: 'evt-1',
        content_text: null,
      }));
      eventRepository.insertEvent(db, makeEvent({
        uuid: 'evt-2',
        content_text: 'Has content',
      }));

      const processed = await pipeline.processUnembeddedEvents();
      expect(processed).toBe(1);
    });

    it('should skip events with empty content_text', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      eventRepository.insertEvent(db, makeEvent({
        uuid: 'evt-1',
        content_text: '',
      }));

      const processed = await pipeline.processUnembeddedEvents();
      expect(processed).toBe(0);
    });

    it('should not re-process already-embedded events', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      eventRepository.insertEvent(db, makeEvent({
        uuid: 'evt-1',
        content_text: 'Already processed',
      }));

      // Process once
      await pipeline.processUnembeddedEvents();

      // Process again
      const processed = await pipeline.processUnembeddedEvents();
      expect(processed).toBe(0);
    });

    it('should respect the limit parameter', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      for (let i = 0; i < 5; i++) {
        eventRepository.insertEvent(db, makeEvent({
          uuid: `evt-${i}`,
          content_text: `Event content ${i}`,
        }));
      }

      const processed = await pipeline.processUnembeddedEvents(2);
      expect(processed).toBe(2);

      const all = embeddingRepository.getAllEmbeddings(db);
      expect(all).toHaveLength(2);
    });
  });

  describe('search', () => {
    it('should embed the query and search for similar content', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      // Store some embeddings first
      await pipeline.embedAndStore('Content about dogs', 'sess-001');
      await pipeline.embedAndStore('Content about cats', 'sess-001');

      const results = await pipeline.search('dogs');

      // The mock client returns different vectors each time, so we
      // just verify the search returns results and calls embed
      expect(client.embed).toHaveBeenCalledWith('dogs');
      expect(Array.isArray(results)).toBe(true);
    });

    it('should return empty results when no embeddings stored', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      const results = await pipeline.search('anything');
      expect(results).toEqual([]);
    });

    it('should respect the limit parameter in search', async () => {
      const client = createMockClient();
      const pipeline = new EmbeddingPipeline({ db, client });

      for (let i = 0; i < 5; i++) {
        await pipeline.embedAndStore(`Content item ${i}`, 'sess-001');
      }

      const results = await pipeline.search('query', 2);
      expect(results.length).toBeLessThanOrEqual(2);
    });
  });
});
