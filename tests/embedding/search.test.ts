import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { cosineSimilarity, searchSimilar } from '../../src/embedding/search.js';
import {
  embeddingRepository,
  serializeEmbedding,
} from '../../src/embedding/repository.js';
import { sessionRepository } from '../../src/db/repositories/sessions.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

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

describe('cosineSimilarity', () => {
  it('should return 1 for identical vectors', () => {
    const v = [1, 2, 3];
    expect(cosineSimilarity(v, v)).toBeCloseTo(1.0, 10);
  });

  it('should return -1 for opposite vectors', () => {
    const a = [1, 0, 0];
    const b = [-1, 0, 0];
    expect(cosineSimilarity(a, b)).toBeCloseTo(-1.0, 10);
  });

  it('should return 0 for orthogonal vectors', () => {
    const a = [1, 0, 0];
    const b = [0, 1, 0];
    expect(cosineSimilarity(a, b)).toBeCloseTo(0.0, 10);
  });

  it('should return 0 for zero vector', () => {
    const a = [1, 2, 3];
    const zero = [0, 0, 0];
    expect(cosineSimilarity(a, zero)).toBe(0);
    expect(cosineSimilarity(zero, a)).toBe(0);
  });

  it('should return 0 for two zero vectors', () => {
    const zero = [0, 0, 0];
    expect(cosineSimilarity(zero, zero)).toBe(0);
  });

  it('should throw for vectors of different lengths', () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(
      'Vector length mismatch',
    );
  });

  it('should compute correctly for known vectors', () => {
    // cos([1,2,3], [4,5,6]) = (4+10+18) / (sqrt(14) * sqrt(77))
    const a = [1, 2, 3];
    const b = [4, 5, 6];
    const expected = 32 / (Math.sqrt(14) * Math.sqrt(77));
    expect(cosineSimilarity(a, b)).toBeCloseTo(expected, 10);
  });

  it('should handle negative values', () => {
    const a = [-1, 2, -3];
    const b = [4, -5, 6];
    // dot = -4 + -10 + -18 = -32
    const dot = -32;
    const magA = Math.sqrt(1 + 4 + 9);
    const magB = Math.sqrt(16 + 25 + 36);
    const expected = dot / (magA * magB);
    expect(cosineSimilarity(a, b)).toBeCloseTo(expected, 10);
  });
});

describe('searchSimilar', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    insertTestSession(db);
  });

  afterEach(() => {
    db.close();
  });

  it('should return empty results with no stored embeddings', () => {
    const results = searchSimilar(db, [1, 0, 0]);
    expect(results).toEqual([]);
  });

  it('should find the most similar embedding', () => {
    // Store two embeddings: one close to [1,0,0] and one far
    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 0,
      content_hash: 'close',
      embedding: serializeEmbedding([0.9, 0.1, 0.0]),
      content_text: 'Close to query',
    });

    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 0,
      content_hash: 'far',
      embedding: serializeEmbedding([0.0, 0.0, 1.0]),
      content_text: 'Far from query',
    });

    const results = searchSimilar(db, [1.0, 0.0, 0.0]);

    expect(results).toHaveLength(2);
    expect(results[0].contentText).toBe('Close to query');
    expect(results[0].similarity).toBeGreaterThan(results[1].similarity);
  });

  it('should respect the limit parameter', () => {
    // Insert 5 embeddings
    for (let i = 0; i < 5; i++) {
      embeddingRepository.insertEmbedding(db, {
        event_id: null,
        session_id: 'sess-001',
        chunk_index: 0,
        content_hash: `hash-${i}`,
        embedding: serializeEmbedding([i * 0.2, 1 - i * 0.2, 0.5]),
        content_text: `Text ${i}`,
      });
    }

    const results = searchSimilar(db, [1.0, 0.0, 0.5], 2);
    expect(results).toHaveLength(2);
  });

  it('should filter by minimum similarity', () => {
    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 0,
      content_hash: 'similar',
      embedding: serializeEmbedding([1.0, 0.0, 0.0]),
      content_text: 'Very similar',
    });

    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 0,
      content_hash: 'dissimilar',
      embedding: serializeEmbedding([0.0, 0.0, 1.0]),
      content_text: 'Not similar',
    });

    const results = searchSimilar(db, [1.0, 0.0, 0.0], 10, 0.9);
    expect(results).toHaveLength(1);
    expect(results[0].contentText).toBe('Very similar');
  });

  it('should skip embeddings with null BLOB', () => {
    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 0,
      content_hash: 'null-emb',
      embedding: null,
      content_text: 'No embedding yet',
    });

    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 0,
      content_hash: 'has-emb',
      embedding: serializeEmbedding([1.0, 0.0, 0.0]),
      content_text: 'Has embedding',
    });

    const results = searchSimilar(db, [1.0, 0.0, 0.0]);
    expect(results).toHaveLength(1);
    expect(results[0].contentText).toBe('Has embedding');
  });

  it('should include embeddingId, sessionId, and chunkIndex in results', () => {
    embeddingRepository.insertEmbedding(db, {
      event_id: null,
      session_id: 'sess-001',
      chunk_index: 3,
      content_hash: 'test',
      embedding: serializeEmbedding([1.0, 0.0]),
      content_text: 'Test content',
    });

    const results = searchSimilar(db, [1.0, 0.0]);
    expect(results).toHaveLength(1);
    expect(results[0].embeddingId).toBeDefined();
    expect(results[0].sessionId).toBe('sess-001');
    expect(results[0].chunkIndex).toBe(3);
    expect(results[0].similarity).toBeCloseTo(1.0, 5);
  });
});
