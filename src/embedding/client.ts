import { logger } from '../shared/logger.js';

// ── Types ────────────────────────────────────────────────────────────────────

export interface EmbeddingClientConfig {
  apiKey: string;
  baseUrl: string;   // e.g. "https://openrouter.ai/api/v1"
  model: string;     // e.g. "google/gemini-embedding-001"
}

export interface EmbeddingResult {
  embedding: number[];
  tokenCount: number;
}

// ── OpenAI-compatible response shape ─────────────────────────────────────────

interface EmbeddingResponseData {
  object: string;
  index: number;
  embedding: number[];
}

interface EmbeddingResponse {
  object: string;
  data: EmbeddingResponseData[];
  model: string;
  usage: {
    prompt_tokens: number;
    total_tokens: number;
  };
}

// ── Client ───────────────────────────────────────────────────────────────────

export class EmbeddingClient {
  constructor(private config: EmbeddingClientConfig) {
    if (!config.apiKey) {
      throw new Error('EmbeddingClient requires an API key');
    }
  }

  /** Generate embedding for a single text. */
  async embed(text: string): Promise<EmbeddingResult> {
    const results = await this.request(text);
    return results[0];
  }

  /** Generate embeddings for multiple texts (batch). */
  async embedBatch(texts: string[]): Promise<EmbeddingResult[]> {
    if (texts.length === 0) return [];
    return this.request(texts);
  }

  // ── Internal ─────────────────────────────────────────────────────────────

  private async request(input: string | string[]): Promise<EmbeddingResult[]> {
    const url = `${this.config.baseUrl}/embeddings`;

    const body = JSON.stringify({
      model: this.config.model,
      input,
    });

    logger.debug({ url, model: this.config.model }, 'Requesting embeddings');

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Embedding API error (${response.status}): ${errorText}`,
      );
    }

    const json = (await response.json()) as EmbeddingResponse;

    const totalTokens = json.usage?.total_tokens ?? 0;
    const count = json.data.length;
    const tokensPerItem = count > 0 ? Math.floor(totalTokens / count) : 0;

    return json.data
      .sort((a, b) => a.index - b.index)
      .map((item) => ({
        embedding: item.embedding,
        tokenCount: tokensPerItem,
      }));
  }
}
