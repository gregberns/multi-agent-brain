import type { Database } from '../db/connection.js';

// ── Row shape (matches the embeddings table) ─────────────────────────────────

export interface EmbeddingRow {
  id?: number;
  event_id: number | null;
  session_id: string | null;
  chunk_index: number;
  content_hash: string;
  embedding: Buffer | null;    // BLOB in SQLite
  content_text: string;
  created_at?: string;
}

// ── Serialisation helpers ────────────────────────────────────────────────────

/** Convert a number[] vector to a Buffer for BLOB storage. */
export function serializeEmbedding(embedding: number[]): Buffer {
  return Buffer.from(new Float32Array(embedding).buffer);
}

/** Convert a BLOB Buffer back to a number[]. */
export function deserializeEmbedding(buffer: Buffer): number[] {
  const f32 = new Float32Array(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength / 4,
  );
  return Array.from(f32);
}

// ── Repository interface ─────────────────────────────────────────────────────

export interface EmbeddingRepository {
  insertEmbedding(db: Database, row: EmbeddingRow): number | bigint;
  getByContentHash(db: Database, hash: string): EmbeddingRow | undefined;
  getAllEmbeddings(db: Database): EmbeddingRow[];
  getBySessionId(db: Database, sessionId: string): EmbeddingRow[];
}

// ── Implementation ───────────────────────────────────────────────────────────

const INSERT_SQL = `
  INSERT INTO embeddings (
    event_id, session_id, chunk_index, content_hash, embedding, content_text
  ) VALUES (?, ?, ?, ?, ?, ?)
`;

export const embeddingRepository: EmbeddingRepository = {
  insertEmbedding(db: Database, row: EmbeddingRow): number | bigint {
    const result = db.run(INSERT_SQL, [
      row.event_id,
      row.session_id,
      row.chunk_index,
      row.content_hash,
      row.embedding,
      row.content_text,
    ]);
    return result.lastInsertRowid;
  },

  getByContentHash(db: Database, hash: string): EmbeddingRow | undefined {
    return db.get<EmbeddingRow>(
      'SELECT * FROM embeddings WHERE content_hash = ?',
      [hash],
    );
  },

  getAllEmbeddings(db: Database): EmbeddingRow[] {
    return db.all<EmbeddingRow>('SELECT * FROM embeddings');
  },

  getBySessionId(db: Database, sessionId: string): EmbeddingRow[] {
    return db.all<EmbeddingRow>(
      'SELECT * FROM embeddings WHERE session_id = ? ORDER BY chunk_index ASC',
      [sessionId],
    );
  },
};
