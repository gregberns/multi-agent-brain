// ── Types ────────────────────────────────────────────────────────────────────

export interface ChunkOptions {
  maxChunkSize?: number;   // Default: 2000 characters
  overlap?: number;        // Default: 200 characters
}

export interface TextChunk {
  text: string;
  index: number;
  startOffset: number;
  endOffset: number;
}

// ── Default values ───────────────────────────────────────────────────────────

const DEFAULT_MAX_CHUNK_SIZE = 2000;
const DEFAULT_OVERLAP = 200;

// ── Implementation ───────────────────────────────────────────────────────────

/**
 * Split text into chunks suitable for embedding.
 *
 * Strategy:
 * 1. Split on paragraph boundaries (`\n\n`) first
 * 2. If a paragraph is too large, split on sentence boundaries (`. `)
 * 3. If a sentence is too large, split on word boundaries (` `)
 * 4. Overlap between consecutive chunks for context continuity
 */
export function chunkText(text: string, options?: ChunkOptions): TextChunk[] {
  if (!text || text.trim().length === 0) {
    return [];
  }

  const maxChunkSize = options?.maxChunkSize ?? DEFAULT_MAX_CHUNK_SIZE;
  const overlap = options?.overlap ?? DEFAULT_OVERLAP;

  // If text fits in a single chunk, return it directly
  if (text.length <= maxChunkSize) {
    return [
      {
        text,
        index: 0,
        startOffset: 0,
        endOffset: text.length,
      },
    ];
  }

  // Split into segments small enough for chunks
  const segments = splitIntoSegments(text, maxChunkSize);

  // Assemble segments into overlapping chunks
  return assembleChunks(segments, maxChunkSize, overlap);
}

// ── Internal helpers ─────────────────────────────────────────────────────────

interface Segment {
  text: string;
  startOffset: number;
}

/**
 * Recursively split text into segments that are each <= maxSize.
 * Tries paragraph boundaries first, then sentences, then words.
 */
function splitIntoSegments(text: string, maxSize: number): Segment[] {
  if (text.length <= maxSize) {
    return [{ text, startOffset: 0 }];
  }

  // Try splitting on paragraph boundaries
  const paragraphs = splitPreserving(text, /\n\n+/);
  if (paragraphs.length > 1) {
    return flatSplitSegments(paragraphs, maxSize);
  }

  // Try splitting on sentence boundaries
  const sentences = splitPreserving(text, /(?<=\.\s)/);
  if (sentences.length > 1) {
    return flatSplitSegments(sentences, maxSize);
  }

  // Fall back to word boundaries
  const words = splitPreserving(text, /(?<=\s)/);
  if (words.length > 1) {
    return flatSplitSegments(words, maxSize);
  }

  // Text is one giant token with no breakpoints; force-split at maxSize
  const result: Segment[] = [];
  for (let i = 0; i < text.length; i += maxSize) {
    result.push({
      text: text.slice(i, i + maxSize),
      startOffset: i,
    });
  }
  return result;
}

/**
 * Split a string using a regex, keeping the delimiter attached to the
 * preceding segment. Returns an array of non-empty string parts.
 */
function splitPreserving(text: string, pattern: RegExp): string[] {
  const parts = text.split(pattern).filter((p) => p.length > 0);
  return parts;
}

/**
 * Given an array of string parts (from splitting), recursively break any
 * that exceed maxSize and track their absolute start offsets.
 */
function flatSplitSegments(parts: string[], maxSize: number): Segment[] {
  const segments: Segment[] = [];
  let offset = 0;

  for (const part of parts) {
    if (part.length <= maxSize) {
      segments.push({ text: part, startOffset: offset });
    } else {
      // Recursively split oversized parts
      const subs = splitIntoSegments(part, maxSize);
      for (const sub of subs) {
        segments.push({
          text: sub.text,
          startOffset: offset + sub.startOffset,
        });
      }
    }
    offset += part.length;
  }

  return segments;
}

/**
 * Assemble segments into chunks with overlap.
 * Greedily packs segments into each chunk up to maxChunkSize,
 * then backs up by `overlap` characters for the next chunk.
 */
function assembleChunks(
  segments: Segment[],
  maxChunkSize: number,
  overlap: number,
): TextChunk[] {
  const chunks: TextChunk[] = [];
  let i = 0;

  while (i < segments.length) {
    let chunkText = '';
    let chunkStart = segments[i].startOffset;
    let startIdx = i;

    // Pack segments into this chunk
    while (i < segments.length) {
      const candidate = chunkText + segments[i].text;
      if (candidate.length > maxChunkSize && chunkText.length > 0) {
        break;
      }
      chunkText = candidate;
      i++;
    }

    const endOffset = chunkStart + chunkText.length;

    chunks.push({
      text: chunkText,
      index: chunks.length,
      startOffset: chunkStart,
      endOffset,
    });

    // If we consumed all segments, we're done
    if (i >= segments.length) break;

    // Back up for overlap: find the segment that starts the overlap region
    if (overlap > 0) {
      const overlapStart = endOffset - overlap;
      // Walk backwards to find the first segment that overlaps
      let backIdx = i - 1;
      while (backIdx > startIdx && segments[backIdx].startOffset >= overlapStart) {
        backIdx--;
      }
      // Start next chunk from the segment after backIdx (at least the one we stopped at)
      i = Math.max(backIdx + 1, startIdx + 1);
    }
  }

  return chunks;
}
