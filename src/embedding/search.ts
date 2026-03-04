import type { Database } from '../db/connection.js';
import { embeddingRepository, deserializeEmbedding } from './repository.js';

// ── Types ────────────────────────────────────────────────────────────────────

export interface SearchResult {
  embeddingId: number;
  sessionId: string | null;
  contentText: string;
  similarity: number;
  chunkIndex: number;
}

// ── Cosine similarity ────────────────────────────────────────────────────────

/**
 * Compute cosine similarity between two vectors.
 *
 * Returns a value between -1 and 1 (1 = identical direction).
 * Returns 0 if either vector has zero magnitude.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(
      `Vector length mismatch: ${a.length} vs ${b.length}`,
    );
  }

  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }

  const magnitude = Math.sqrt(magA) * Math.sqrt(magB);

  if (magnitude === 0) return 0;

  return dot / magnitude;
}

// ── Vector search ────────────────────────────────────────────────────────────

/**
 * Search for similar content using vector similarity.
 *
 * Loads all embeddings into memory, computes cosine similarity against the
 * query vector, and returns the top results above the minimum threshold.
 *
 * This brute-force approach is acceptable for a local tool with a reasonable
 * number of embeddings (up to tens of thousands).
 */
export function searchSimilar(
  db: Database,
  queryEmbedding: number[],
  limit: number = 10,
  minSimilarity: number = 0.0,
): SearchResult[] {
  const allRows = embeddingRepository.getAllEmbeddings(db);

  const scored: SearchResult[] = [];

  for (const row of allRows) {
    if (!row.embedding) continue;

    const storedVec = deserializeEmbedding(row.embedding as Buffer);
    const similarity = cosineSimilarity(queryEmbedding, storedVec);

    if (similarity >= minSimilarity) {
      scored.push({
        embeddingId: row.id!,
        sessionId: row.session_id,
        contentText: row.content_text,
        similarity,
        chunkIndex: row.chunk_index,
      });
    }
  }

  // Sort by similarity descending, take top `limit`
  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, limit);
}
