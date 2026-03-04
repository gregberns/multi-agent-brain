// ─── JSONL Parser ────────────────────────────────────────────────────────────
// Pure module that parses Claude JSONL event lines into structured ParsedEvent objects.
// No side effects, no database calls - purely functional.

/** Structured representation of a parsed JSONL event */
export interface ParsedEvent {
  type: string;
  uuid: string | null;
  sessionId: string;
  parentUuid: string | null;
  timestamp: string;

  // Extracted content
  contentText: string | null;
  model: string | null;
  toolName: string | null;
  tokenInput: number | null;
  tokenOutput: number | null;

  // Agent status signals
  slug: string | null;
  cwd: string | null;
  gitBranch: string | null;
  version: string | null;

  // Raw data
  raw: Record<string, unknown>;
}

/**
 * Extract a human-readable timestamp from an event object.
 * Timestamps can be at the top level, nested inside `snapshot`, or nested inside `data`.
 */
export function extractTimestamp(event: Record<string, unknown>): string | null {
  // Top-level timestamp
  if (typeof event.timestamp === 'string') {
    return event.timestamp;
  }

  // Nested in snapshot (file-history-snapshot events)
  if (event.snapshot && typeof event.snapshot === 'object') {
    const snapshot = event.snapshot as Record<string, unknown>;
    if (typeof snapshot.timestamp === 'string') {
      return snapshot.timestamp;
    }
  }

  // Nested in data (progress events)
  if (event.data && typeof event.data === 'object') {
    const data = event.data as Record<string, unknown>;
    if (typeof data.timestamp === 'string') {
      return data.timestamp;
    }
  }

  return null;
}

/**
 * Extract readable text content from any event type.
 *
 * - user events: message.content (string)
 * - assistant events: concatenated text blocks from message.content array
 * - progress events: data.type description
 * - system events: subtype description
 * - queue-operation: the queued content
 * - file-history-snapshot: null (no meaningful text)
 */
export function extractContentText(event: Record<string, unknown>): string | null {
  const type = event.type;

  if (type === 'user') {
    const message = event.message as Record<string, unknown> | undefined;
    if (message && typeof message.content === 'string') {
      return message.content;
    }
    return null;
  }

  if (type === 'assistant') {
    const message = event.message as Record<string, unknown> | undefined;
    if (!message) return null;

    const content = message.content;
    if (!Array.isArray(content)) return null;

    const textParts: string[] = [];
    for (const block of content) {
      if (
        block &&
        typeof block === 'object' &&
        (block as Record<string, unknown>).type === 'text' &&
        typeof (block as Record<string, unknown>).text === 'string'
      ) {
        textParts.push((block as Record<string, unknown>).text as string);
      }
    }

    return textParts.length > 0 ? textParts.join('\n') : null;
  }

  if (type === 'progress') {
    const data = event.data as Record<string, unknown> | undefined;
    if (data && typeof data.type === 'string') {
      return `progress: ${data.type}`;
    }
    return null;
  }

  if (type === 'system') {
    const subtype = event.subtype;
    if (typeof subtype === 'string') {
      return `system: ${subtype}`;
    }
    return null;
  }

  if (type === 'queue-operation') {
    if (typeof event.content === 'string') {
      return event.content;
    }
    return null;
  }

  return null;
}

/**
 * Extract token usage from an event (typically assistant events).
 * Returns { input, output } or null if no usage data found.
 */
export function extractTokenUsage(
  event: Record<string, unknown>,
): { input: number; output: number } | null {
  const message = event.message as Record<string, unknown> | undefined;
  if (!message) return null;

  const usage = message.usage as Record<string, unknown> | undefined;
  if (!usage) return null;

  const input = typeof usage.input_tokens === 'number' ? usage.input_tokens : null;
  const output = typeof usage.output_tokens === 'number' ? usage.output_tokens : null;

  if (input === null && output === null) return null;

  return {
    input: input ?? 0,
    output: output ?? 0,
  };
}

/**
 * Extract tool names from tool_use content blocks in an event.
 * Returns an array of tool names (may be empty).
 */
export function extractToolNames(event: Record<string, unknown>): string[] {
  const message = event.message as Record<string, unknown> | undefined;
  if (!message) return [];

  const content = message.content;
  if (!Array.isArray(content)) return [];

  const names: string[] = [];
  for (const block of content) {
    if (
      block &&
      typeof block === 'object' &&
      (block as Record<string, unknown>).type === 'tool_use' &&
      typeof (block as Record<string, unknown>).name === 'string'
    ) {
      names.push((block as Record<string, unknown>).name as string);
    }
  }

  return names;
}

/**
 * Parse a single JSONL line into a ParsedEvent.
 *
 * @param line - A single line from a JSONL file
 * @param fallbackSessionId - Session ID extracted from the filename, used when the event
 *                            doesn't contain its own sessionId field
 * @returns A ParsedEvent or null if the line cannot be parsed
 */
export function parseLine(line: string, fallbackSessionId: string): ParsedEvent | null {
  const trimmed = line.trim();
  if (trimmed === '') return null;

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }

  // Must be an object
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }

  // Must have a type
  const type = raw.type;
  if (typeof type !== 'string') {
    return null;
  }

  // Extract uuid (may be absent for some event types)
  const uuid = typeof raw.uuid === 'string' ? raw.uuid : null;

  // Extract sessionId from event or use fallback
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId : fallbackSessionId;

  // Extract parentUuid
  const parentUuid = typeof raw.parentUuid === 'string' ? raw.parentUuid : null;

  // Extract timestamp
  const timestamp = extractTimestamp(raw) ?? new Date().toISOString();

  // Extract content text
  const contentText = extractContentText(raw);

  // Extract model
  let model: string | null = null;
  const message = raw.message as Record<string, unknown> | undefined;
  if (message && typeof message.model === 'string') {
    model = message.model;
  }

  // Extract first tool name (for currentTask tracking)
  const toolNames = extractToolNames(raw);
  const toolName = toolNames.length > 0 ? toolNames[0] : null;

  // Extract token usage
  const usage = extractTokenUsage(raw);
  const tokenInput = usage?.input ?? null;
  const tokenOutput = usage?.output ?? null;

  // Extract agent status signals
  const slug = typeof raw.slug === 'string' ? raw.slug : null;
  const cwd = typeof raw.cwd === 'string' ? raw.cwd : null;
  const gitBranch = typeof raw.gitBranch === 'string' ? raw.gitBranch : null;
  const version = typeof raw.version === 'string' ? raw.version : null;

  return {
    type,
    uuid,
    sessionId,
    parentUuid,
    timestamp,
    contentText,
    model,
    toolName,
    tokenInput,
    tokenOutput,
    slug,
    cwd,
    gitBranch,
    version,
    raw,
  };
}
