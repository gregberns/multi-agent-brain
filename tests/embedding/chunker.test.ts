import { describe, it, expect } from 'vitest';
import { chunkText } from '../../src/embedding/chunker.js';

describe('chunkText', () => {
  it('should return empty array for empty text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   ')).toEqual([]);
  });

  it('should return single chunk for short text', () => {
    const text = 'Hello world, this is a short text.';
    const chunks = chunkText(text, { maxChunkSize: 200 });

    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe(text);
    expect(chunks[0].index).toBe(0);
    expect(chunks[0].startOffset).toBe(0);
    expect(chunks[0].endOffset).toBe(text.length);
  });

  it('should split long text into multiple chunks', () => {
    // Build a string that is well over 100 chars
    const text = 'word '.repeat(100); // 500 chars
    const chunks = chunkText(text, { maxChunkSize: 100, overlap: 0 });

    expect(chunks.length).toBeGreaterThan(1);
    // Every chunk should be <= maxChunkSize
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(100);
    }
  });

  it('should respect the maxChunkSize parameter', () => {
    const text = 'A'.repeat(500);
    const chunks = chunkText(text, { maxChunkSize: 150, overlap: 0 });

    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(150);
    }
  });

  it('should produce overlapping chunks when overlap > 0', () => {
    // Use many short sentences so multiple segments fit per chunk.
    // Each sentence is ~20 chars, maxChunkSize=100 fits ~5, overlap=40 backs up ~2.
    const sentences: string[] = [];
    for (let i = 0; i < 30; i++) {
      sentences.push(`Sentence number ${i}.`);
    }
    const text = sentences.join(' ');

    const chunks = chunkText(text, { maxChunkSize: 100, overlap: 40 });

    expect(chunks.length).toBeGreaterThanOrEqual(3);

    // With overlap, some content should be shared between consecutive chunks
    let hasOverlap = false;
    for (let i = 0; i < chunks.length - 1; i++) {
      const endOfCurrent = chunks[i].endOffset;
      const startOfNext = chunks[i + 1].startOffset;
      if (startOfNext < endOfCurrent) {
        hasOverlap = true;
        break;
      }
    }
    expect(hasOverlap).toBe(true);
  });

  it('should split on paragraph boundaries first', () => {
    const text = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
    const chunks = chunkText(text, { maxChunkSize: 30, overlap: 0 });

    // Each paragraph is short enough, so they should be separate chunks
    expect(chunks.length).toBeGreaterThanOrEqual(2);
  });

  it('should split on sentence boundaries as fallback', () => {
    // One paragraph with multiple sentences
    const text = 'First sentence. Second sentence. Third sentence. Fourth sentence. Fifth sentence. Sixth sentence.';
    const chunks = chunkText(text, { maxChunkSize: 50, overlap: 0 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(50);
    }
  });

  it('should assign incrementing indices', () => {
    const text = 'word '.repeat(200);
    const chunks = chunkText(text, { maxChunkSize: 100, overlap: 0 });

    for (let i = 0; i < chunks.length; i++) {
      expect(chunks[i].index).toBe(i);
    }
  });

  it('should use defaults when no options provided', () => {
    const text = 'Short text.';
    const chunks = chunkText(text);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe(text);
  });

  it('should handle text with only whitespace separators', () => {
    const text = 'a '.repeat(500);
    const chunks = chunkText(text, { maxChunkSize: 100, overlap: 0 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(100);
    }
  });
});
