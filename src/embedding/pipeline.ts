import crypto from 'node:crypto';
import type { Database } from '../db/connection.js';
import type { EmbeddingClient } from './client.js';
import { chunkText, type ChunkOptions } from './chunker.js';
import {
  embeddingRepository,
  serializeEmbedding,
} from './repository.js';
import { searchSimilar, type SearchResult } from './search.js';
import { logger } from '../shared/logger.js';

// ── Types ────────────────────────────────────────────────────────────────────

export interface PipelineConfig {
  db: Database;
  client: EmbeddingClient;
  chunkOptions?: ChunkOptions;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Compute SHA-256 hash of a string. */
function contentHash(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// ── Pipeline ─────────────────────────────────────────────────────────────────

export class EmbeddingPipeline {
  private db: Database;
  private client: EmbeddingClient;
  private chunkOptions: ChunkOptions | undefined;

  constructor(config: PipelineConfig) {
    this.db = config.db;
    this.client = config.client;
    this.chunkOptions = config.chunkOptions;
  }

  /**
   * Embed a single text and store it.
   *
   * Steps:
   * 1. Chunk the text
   * 2. For each chunk, check if content hash already exists (idempotent)
   * 3. Embed the new chunks
   * 4. Store embeddings in the database
   */
  async embedAndStore(
    text: string,
    sessionId?: string,
    eventId?: number,
  ): Promise<void> {
    const chunks = chunkText(text, this.chunkOptions);

    if (chunks.length === 0) {
      logger.debug('No chunks produced; skipping embedding');
      return;
    }

    // Determine which chunks need embedding (skip duplicates)
    const newChunks: Array<{ text: string; index: number; hash: string }> = [];

    for (const chunk of chunks) {
      const hash = contentHash(chunk.text);
      const existing = embeddingRepository.getByContentHash(this.db, hash);
      if (existing) {
        logger.debug({ hash }, 'Chunk already embedded; skipping');
        continue;
      }
      newChunks.push({ text: chunk.text, index: chunk.index, hash });
    }

    if (newChunks.length === 0) {
      logger.debug('All chunks already embedded; nothing to do');
      return;
    }

    // Embed all new chunks in a single batch
    const texts = newChunks.map((c) => c.text);
    const results = await this.client.embedBatch(texts);

    // Store each embedding
    this.db.transaction(() => {
      for (let i = 0; i < newChunks.length; i++) {
        const chunk = newChunks[i];
        const result = results[i];

        embeddingRepository.insertEmbedding(this.db, {
          event_id: eventId ?? null,
          session_id: sessionId ?? null,
          chunk_index: chunk.index,
          content_hash: chunk.hash,
          embedding: serializeEmbedding(result.embedding),
          content_text: chunk.text,
        });
      }
    });

    logger.info(
      { chunksEmbedded: newChunks.length, totalChunks: chunks.length },
      'Embedded and stored text chunks',
    );
  }

  /**
   * Process un-embedded events from the database.
   *
   * Finds events with content_text that don't have matching embeddings
   * and processes them through the pipeline.
   *
   * Returns the number of events processed.
   */
  async processUnembeddedEvents(limit: number = 100): Promise<number> {
    // Find events whose content_text is not yet embedded.
    // We join on content_hash to detect already-embedded content.
    const unembeddedEvents = this.db.all<{
      id: number;
      session_id: string;
      content_text: string;
    }>(
      `SELECT e.id, e.session_id, e.content_text
       FROM events e
       WHERE e.content_text IS NOT NULL
         AND e.content_text != ''
         AND NOT EXISTS (
           SELECT 1 FROM embeddings emb WHERE emb.event_id = e.id
         )
       ORDER BY e.id ASC
       LIMIT ?`,
      [limit],
    );

    logger.info({ count: unembeddedEvents.length }, 'Found un-embedded events');

    let processed = 0;

    for (const event of unembeddedEvents) {
      await this.embedAndStore(
        event.content_text,
        event.session_id,
        event.id,
      );
      processed++;
    }

    return processed;
  }

  /**
   * Search for similar content.
   *
   * Embeds the query text and runs vector similarity search.
   */
  async search(query: string, limit: number = 10): Promise<SearchResult[]> {
    const result = await this.client.embed(query);
    return searchSimilar(this.db, result.embedding, limit);
  }
}
