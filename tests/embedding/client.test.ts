import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EmbeddingClient } from '../../src/embedding/client.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeConfig(overrides?: Record<string, string>) {
  return {
    apiKey: 'test-api-key',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-embedding-001',
    ...overrides,
  };
}

function makeSuccessResponse(embeddings: number[][], totalTokens: number = 100) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      object: 'list',
      data: embeddings.map((emb, i) => ({
        object: 'embedding',
        index: i,
        embedding: emb,
      })),
      model: 'google/gemini-embedding-001',
      usage: {
        prompt_tokens: totalTokens,
        total_tokens: totalTokens,
      },
    }),
    text: async () => '',
  };
}

function makeErrorResponse(status: number, message: string) {
  return {
    ok: false,
    status,
    json: async () => ({ error: { message } }),
    text: async () => JSON.stringify({ error: { message } }),
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('EmbeddingClient', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('should throw if no API key is provided', () => {
    expect(() => new EmbeddingClient(makeConfig({ apiKey: '' }))).toThrow(
      'EmbeddingClient requires an API key',
    );
  });

  it('should embed a single text', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      makeSuccessResponse([[0.1, 0.2, 0.3]], 50),
    );
    globalThis.fetch = mockFetch;

    const client = new EmbeddingClient(makeConfig());
    const result = await client.embed('Hello world');

    expect(result.embedding).toEqual([0.1, 0.2, 0.3]);
    expect(result.tokenCount).toBe(50);

    // Verify the request
    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/embeddings');
    expect(options.method).toBe('POST');
    expect(options.headers['Authorization']).toBe('Bearer test-api-key');
    expect(options.headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(options.body);
    expect(body.model).toBe('google/gemini-embedding-001');
    expect(body.input).toBe('Hello world');
  });

  it('should embed a batch of texts', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      makeSuccessResponse(
        [
          [0.1, 0.2, 0.3],
          [0.4, 0.5, 0.6],
        ],
        200,
      ),
    );
    globalThis.fetch = mockFetch;

    const client = new EmbeddingClient(makeConfig());
    const results = await client.embedBatch(['Hello', 'World']);

    expect(results).toHaveLength(2);
    expect(results[0].embedding).toEqual([0.1, 0.2, 0.3]);
    expect(results[1].embedding).toEqual([0.4, 0.5, 0.6]);
    expect(results[0].tokenCount).toBe(100); // 200 / 2
    expect(results[1].tokenCount).toBe(100);
  });

  it('should return empty array for empty batch', async () => {
    const client = new EmbeddingClient(makeConfig());
    const results = await client.embedBatch([]);

    expect(results).toEqual([]);
  });

  it('should handle API error responses', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      makeErrorResponse(429, 'Rate limit exceeded'),
    );
    globalThis.fetch = mockFetch;

    const client = new EmbeddingClient(makeConfig());

    await expect(client.embed('test')).rejects.toThrow(
      'Embedding API error (429)',
    );
  });

  it('should handle 500 server errors', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      makeErrorResponse(500, 'Internal server error'),
    );
    globalThis.fetch = mockFetch;

    const client = new EmbeddingClient(makeConfig());

    await expect(client.embed('test')).rejects.toThrow(
      'Embedding API error (500)',
    );
  });

  it('should sort response data by index', async () => {
    // Return data in reversed order
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        object: 'list',
        data: [
          { object: 'embedding', index: 1, embedding: [0.4, 0.5, 0.6] },
          { object: 'embedding', index: 0, embedding: [0.1, 0.2, 0.3] },
        ],
        model: 'google/gemini-embedding-001',
        usage: { prompt_tokens: 100, total_tokens: 100 },
      }),
      text: async () => '',
    });
    globalThis.fetch = mockFetch;

    const client = new EmbeddingClient(makeConfig());
    const results = await client.embedBatch(['first', 'second']);

    // Should be sorted by index
    expect(results[0].embedding).toEqual([0.1, 0.2, 0.3]);
    expect(results[1].embedding).toEqual([0.4, 0.5, 0.6]);
  });

  it('should handle network errors', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network failure'));
    globalThis.fetch = mockFetch;

    const client = new EmbeddingClient(makeConfig());

    await expect(client.embed('test')).rejects.toThrow('Network failure');
  });
});
