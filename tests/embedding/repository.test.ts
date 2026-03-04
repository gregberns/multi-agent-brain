import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import {
  embeddingRepository,
  serializeEmbedding,
  deserializeEmbedding,
  type EmbeddingRow,
} from '../../src/embedding/repository.js';
import { sessionRepository } from '../../src/db/repositories/sessions.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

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

function makeEmbeddingRow(overrides: Partial<EmbeddingRow> = {}): EmbeddingRow {
  return {
    event_id: null,
    session_id: 'sess-001',
    chunk_index: 0,
    content_hash: 'abc123',
    embedding: serializeEmbedding([0.1, 0.2, 0.3, 0.4]),
    content_text: 'Hello world',
    ...overrides,
  };
}

describe('Embedding serialization', () => {
  it('should serialize and deserialize a vector', () => {
    const original = [0.1, 0.2, 0.3, 0.4, 0.5];
    const buffer = serializeEmbedding(original);

    expect(buffer).toBeInstanceOf(Buffer);
    // Float32 = 4 bytes per element
    expect(buffer.byteLength).toBe(original.length * 4);

    const restored = deserializeEmbedding(buffer);
    expect(restored).toHaveLength(original.length);
    // Float32 has limited precision, so check approximately
    for (let i = 0; i < original.length; i++) {
      expect(restored[i]).toBeCloseTo(original[i], 5);
    }
  });

  it('should handle empty vector', () => {
    const original: number[] = [];
    const buffer = serializeEmbedding(original);
    const restored = deserializeEmbedding(buffer);
    expect(restored).toEqual([]);
  });
});

describe('Embedding repository', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    insertTestSession(db);
  });

  afterEach(() => {
    db.close();
  });

  it('should insert and retrieve an embedding', () => {
    const row = makeEmbeddingRow();
    const rowid = embeddingRepository.insertEmbedding(db, row);
    expect(rowid).toBeTruthy();

    const all = embeddingRepository.getAllEmbeddings(db);
    expect(all).toHaveLength(1);
    expect(all[0].content_text).toBe('Hello world');
    expect(all[0].content_hash).toBe('abc123');
    expect(all[0].chunk_index).toBe(0);
    expect(all[0].session_id).toBe('sess-001');
  });

  it('should retrieve embedding by content hash', () => {
    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({ content_hash: 'hash-aaa' }));
    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({ content_hash: 'hash-bbb', content_text: 'Goodbye' }));

    const result = embeddingRepository.getByContentHash(db, 'hash-bbb');
    expect(result).toBeDefined();
    expect(result!.content_text).toBe('Goodbye');
  });

  it('should return undefined for non-existent content hash', () => {
    const result = embeddingRepository.getByContentHash(db, 'nonexistent');
    expect(result).toBeUndefined();
  });

  it('should store and retrieve BLOB embedding correctly', () => {
    const vector = [1.0, 2.0, 3.0, -1.5, 0.0];
    const row = makeEmbeddingRow({
      content_hash: 'blob-test',
      embedding: serializeEmbedding(vector),
    });
    embeddingRepository.insertEmbedding(db, row);

    const retrieved = embeddingRepository.getByContentHash(db, 'blob-test');
    expect(retrieved).toBeDefined();
    expect(retrieved!.embedding).toBeTruthy();

    const restored = deserializeEmbedding(retrieved!.embedding as Buffer);
    expect(restored).toHaveLength(vector.length);
    for (let i = 0; i < vector.length; i++) {
      expect(restored[i]).toBeCloseTo(vector[i], 5);
    }
  });

  it('should get embeddings by session ID', () => {
    insertTestSession(db, 'sess-002');

    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({
      content_hash: 'h1',
      session_id: 'sess-001',
      content_text: 'First',
    }));
    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({
      content_hash: 'h2',
      session_id: 'sess-002',
      content_text: 'Second',
    }));
    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({
      content_hash: 'h3',
      session_id: 'sess-001',
      content_text: 'Third',
      chunk_index: 1,
    }));

    const sess1 = embeddingRepository.getBySessionId(db, 'sess-001');
    expect(sess1).toHaveLength(2);
    // Should be ordered by chunk_index
    expect(sess1[0].content_text).toBe('First');
    expect(sess1[1].content_text).toBe('Third');

    const sess2 = embeddingRepository.getBySessionId(db, 'sess-002');
    expect(sess2).toHaveLength(1);
    expect(sess2[0].content_text).toBe('Second');
  });

  it('should return empty array for session with no embeddings', () => {
    const result = embeddingRepository.getBySessionId(db, 'sess-001');
    expect(result).toEqual([]);
  });

  it('should handle null embedding (no vector stored yet)', () => {
    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({
      content_hash: 'null-emb',
      embedding: null,
    }));

    const result = embeddingRepository.getByContentHash(db, 'null-emb');
    expect(result).toBeDefined();
    expect(result!.embedding).toBeNull();
  });

  it('should handle null event_id and session_id', () => {
    embeddingRepository.insertEmbedding(db, makeEmbeddingRow({
      content_hash: 'null-refs',
      event_id: null,
      session_id: null,
    }));

    const result = embeddingRepository.getByContentHash(db, 'null-refs');
    expect(result).toBeDefined();
    expect(result!.event_id).toBeNull();
    expect(result!.session_id).toBeNull();
  });
});
