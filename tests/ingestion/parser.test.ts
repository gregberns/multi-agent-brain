import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseLine,
  extractContentText,
  extractTokenUsage,
  extractToolNames,
  extractTimestamp,
} from '../../src/ingestion/parser.js';

// Load fixture data
const fixturesPath = path.resolve(__dirname, '../fixtures/sample-events.jsonl');
const fixtureLines = readFileSync(fixturesPath, 'utf-8').split('\n').filter(Boolean);

const FALLBACK_SESSION_ID = '4421328f-737f-4ac0-aada-21cd78077440';

describe('parseLine', () => {
  it('should parse a user event correctly', () => {
    const result = parseLine(fixtureLines[1], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('user');
    expect(result!.uuid).toBe('user-001');
    expect(result!.sessionId).toBe(FALLBACK_SESSION_ID);
    expect(result!.parentUuid).toBeNull(); // parentUuid is null in the event
    expect(result!.contentText).toBe('Hello, I need help with my project.');
    expect(result!.cwd).toBe('/Users/greg/github/multi-agent-brain');
    expect(result!.gitBranch).toBe('HEAD');
    expect(result!.version).toBe('2.1.66');
    expect(result!.model).toBeNull();
    expect(result!.toolName).toBeNull();
    expect(result!.tokenInput).toBeNull();
    expect(result!.tokenOutput).toBeNull();
    expect(result!.timestamp).toBe('2026-03-04T09:22:44.000Z');
  });

  it('should parse an assistant event with text content', () => {
    const result = parseLine(fixtureLines[2], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('assistant');
    expect(result!.uuid).toBe('asst-001');
    expect(result!.parentUuid).toBe('user-001');
    expect(result!.contentText).toBe("I'll help you with that.");
    expect(result!.model).toBe('claude-opus-4-6');
    expect(result!.tokenInput).toBe(100);
    expect(result!.tokenOutput).toBe(50);
    expect(result!.toolName).toBeNull();
  });

  it('should parse an assistant event with tool_use content', () => {
    const result = parseLine(fixtureLines[3], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('assistant');
    expect(result!.uuid).toBe('asst-002');
    expect(result!.parentUuid).toBe('asst-001');
    expect(result!.toolName).toBe('Read');
    expect(result!.slug).toBe('cheeky-waddling-spark');
    expect(result!.model).toBe('claude-opus-4-6');
    expect(result!.tokenInput).toBe(150);
    expect(result!.tokenOutput).toBe(30);
    expect(result!.contentText).toBeNull(); // tool_use blocks have no text
  });

  it('should parse a file-history-snapshot event (no uuid, no sessionId)', () => {
    const result = parseLine(fixtureLines[0], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('file-history-snapshot');
    expect(result!.uuid).toBeNull();
    expect(result!.sessionId).toBe(FALLBACK_SESSION_ID); // Falls back to filename-derived ID
    expect(result!.contentText).toBeNull();
  });

  it('should parse a progress event', () => {
    const result = parseLine(fixtureLines[4], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('progress');
    expect(result!.uuid).toBe('prog-001');
    expect(result!.sessionId).toBe(FALLBACK_SESSION_ID);
    expect(result!.contentText).toBe('progress: hook_progress');
    expect(result!.timestamp).toBe('2026-03-04T09:22:47.000Z');
  });

  it('should parse a queue-operation event (no uuid)', () => {
    const result = parseLine(fixtureLines[5], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('queue-operation');
    expect(result!.uuid).toBeNull();
    expect(result!.sessionId).toBe(FALLBACK_SESSION_ID);
    expect(result!.contentText).toBe('Work on something else');
    expect(result!.timestamp).toBe('2026-03-04T09:30:42.099Z');
  });

  it('should parse a system event', () => {
    const result = parseLine(fixtureLines[6], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.type).toBe('system');
    expect(result!.uuid).toBe('sys-001');
    expect(result!.sessionId).toBe(FALLBACK_SESSION_ID);
    expect(result!.contentText).toBe('system: turn_duration');
    expect(result!.timestamp).toBe('2026-03-04T09:25:00.000Z');
  });

  it('should return null for empty lines', () => {
    expect(parseLine('', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('  ', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('\n', FALLBACK_SESSION_ID)).toBeNull();
  });

  it('should return null for invalid JSON', () => {
    expect(parseLine('not json at all', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('{invalid}', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('{"incomplete":', FALLBACK_SESSION_ID)).toBeNull();
  });

  it('should return null for JSON without a type field', () => {
    expect(parseLine('{"uuid":"abc","sessionId":"s1"}', FALLBACK_SESSION_ID)).toBeNull();
  });

  it('should return null for non-object JSON values', () => {
    expect(parseLine('"just a string"', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('42', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('[1,2,3]', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('true', FALLBACK_SESSION_ID)).toBeNull();
    expect(parseLine('null', FALLBACK_SESSION_ID)).toBeNull();
  });

  it('should use fallback sessionId when event has no sessionId', () => {
    const line = '{"type":"file-history-snapshot","snapshot":{},"timestamp":"2026-01-01T00:00:00Z"}';
    const result = parseLine(line, 'my-fallback-session');

    expect(result).not.toBeNull();
    expect(result!.sessionId).toBe('my-fallback-session');
  });

  it('should prefer event sessionId over fallback', () => {
    const line = '{"type":"user","sessionId":"event-session","uuid":"u1","timestamp":"2026-01-01T00:00:00Z","message":{"role":"user","content":"hi"}}';
    const result = parseLine(line, 'fallback-session');

    expect(result).not.toBeNull();
    expect(result!.sessionId).toBe('event-session');
  });

  it('should preserve the raw data', () => {
    const result = parseLine(fixtureLines[1], FALLBACK_SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.raw.type).toBe('user');
    expect(result!.raw.uuid).toBe('user-001');
    expect((result!.raw.message as Record<string, unknown>).content).toBe(
      'Hello, I need help with my project.',
    );
  });
});

describe('extractContentText', () => {
  it('should extract text from user events', () => {
    const event = { type: 'user', message: { role: 'user', content: 'Hello world' } };
    expect(extractContentText(event)).toBe('Hello world');
  });

  it('should extract text from assistant text blocks', () => {
    const event = {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'First part.' },
          { type: 'text', text: 'Second part.' },
        ],
      },
    };
    expect(extractContentText(event)).toBe('First part.\nSecond part.');
  });

  it('should return null for assistant events with only tool_use blocks', () => {
    const event = {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }],
      },
    };
    expect(extractContentText(event)).toBeNull();
  });

  it('should extract text from assistant events with mixed content', () => {
    const event = {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Let me read that file.' },
          { type: 'tool_use', id: 't1', name: 'Read', input: {} },
        ],
      },
    };
    expect(extractContentText(event)).toBe('Let me read that file.');
  });

  it('should return progress description for progress events', () => {
    const event = { type: 'progress', data: { type: 'hook_progress' } };
    expect(extractContentText(event)).toBe('progress: hook_progress');
  });

  it('should return system subtype description for system events', () => {
    const event = { type: 'system', subtype: 'turn_duration' };
    expect(extractContentText(event)).toBe('system: turn_duration');
  });

  it('should extract content from queue-operation events', () => {
    const event = { type: 'queue-operation', operation: 'enqueue', content: 'Do something' };
    expect(extractContentText(event)).toBe('Do something');
  });

  it('should return null for file-history-snapshot events', () => {
    const event = { type: 'file-history-snapshot', snapshot: {} };
    expect(extractContentText(event)).toBeNull();
  });

  it('should return null for unknown event types', () => {
    const event = { type: 'unknown-type' };
    expect(extractContentText(event)).toBeNull();
  });

  it('should return null for user events with missing message', () => {
    const event = { type: 'user' };
    expect(extractContentText(event)).toBeNull();
  });

  it('should return null for assistant events with non-array content', () => {
    const event = {
      type: 'assistant',
      message: { role: 'assistant', content: 'not an array' },
    };
    expect(extractContentText(event)).toBeNull();
  });
});

describe('extractTokenUsage', () => {
  it('should extract token usage from an assistant event', () => {
    const event = {
      type: 'assistant',
      message: {
        usage: { input_tokens: 100, output_tokens: 50 },
      },
    };
    const usage = extractTokenUsage(event);
    expect(usage).toEqual({ input: 100, output: 50 });
  });

  it('should include cache tokens in raw counts', () => {
    const event = {
      type: 'assistant',
      message: {
        usage: {
          input_tokens: 100,
          output_tokens: 50,
          cache_creation_input_tokens: 200,
          cache_read_input_tokens: 50,
        },
      },
    };
    const usage = extractTokenUsage(event);
    // extractTokenUsage only reports input_tokens and output_tokens
    expect(usage).toEqual({ input: 100, output: 50 });
  });

  it('should return null when there is no message', () => {
    const event = { type: 'progress', data: {} };
    expect(extractTokenUsage(event)).toBeNull();
  });

  it('should return null when there is no usage', () => {
    const event = { type: 'assistant', message: { role: 'assistant', content: [] } };
    expect(extractTokenUsage(event)).toBeNull();
  });

  it('should handle missing individual token counts gracefully', () => {
    const event = {
      type: 'assistant',
      message: { usage: { input_tokens: 100 } },
    };
    const usage = extractTokenUsage(event);
    expect(usage).toEqual({ input: 100, output: 0 });
  });

  it('should return null when usage has no numeric token values', () => {
    const event = {
      type: 'assistant',
      message: { usage: { model: 'some-model' } },
    };
    expect(extractTokenUsage(event)).toBeNull();
  });
});

describe('extractToolNames', () => {
  it('should extract tool names from tool_use blocks', () => {
    const event = {
      message: {
        content: [
          { type: 'tool_use', id: 't1', name: 'Read', input: {} },
          { type: 'tool_use', id: 't2', name: 'Bash', input: {} },
        ],
      },
    };
    expect(extractToolNames(event)).toEqual(['Read', 'Bash']);
  });

  it('should return empty array when no tool_use blocks', () => {
    const event = {
      message: {
        content: [{ type: 'text', text: 'hello' }],
      },
    };
    expect(extractToolNames(event)).toEqual([]);
  });

  it('should return empty array when no message', () => {
    expect(extractToolNames({ type: 'progress' })).toEqual([]);
  });

  it('should return empty array when content is not an array', () => {
    const event = { message: { content: 'not an array' } };
    expect(extractToolNames(event)).toEqual([]);
  });

  it('should handle mixed content blocks', () => {
    const event = {
      message: {
        content: [
          { type: 'text', text: 'Let me check.' },
          { type: 'tool_use', id: 't1', name: 'Glob', input: {} },
          { type: 'text', text: 'And also...' },
          { type: 'tool_use', id: 't2', name: 'Grep', input: {} },
        ],
      },
    };
    expect(extractToolNames(event)).toEqual(['Glob', 'Grep']);
  });
});

describe('extractTimestamp', () => {
  it('should extract top-level timestamp', () => {
    const event = { timestamp: '2026-03-04T09:22:44.000Z' };
    expect(extractTimestamp(event)).toBe('2026-03-04T09:22:44.000Z');
  });

  it('should extract timestamp from snapshot', () => {
    const event = {
      snapshot: { timestamp: '2026-03-04T09:22:40.846Z' },
    };
    expect(extractTimestamp(event)).toBe('2026-03-04T09:22:40.846Z');
  });

  it('should prefer top-level timestamp over nested', () => {
    const event = {
      timestamp: '2026-03-04T09:22:44.000Z',
      snapshot: { timestamp: '2026-03-04T09:22:40.846Z' },
    };
    expect(extractTimestamp(event)).toBe('2026-03-04T09:22:44.000Z');
  });

  it('should extract timestamp from data object', () => {
    const event = {
      data: { timestamp: '2026-03-04T10:00:00.000Z' },
    };
    expect(extractTimestamp(event)).toBe('2026-03-04T10:00:00.000Z');
  });

  it('should return null when no timestamp found', () => {
    const event = { type: 'user', uuid: 'abc' };
    expect(extractTimestamp(event)).toBeNull();
  });

  it('should return null for non-string timestamps', () => {
    const event = { timestamp: 12345 };
    expect(extractTimestamp(event)).toBeNull();
  });
});

describe('parseLine with real fixture data', () => {
  it('should parse all fixture lines without errors', () => {
    const results = fixtureLines.map((line) => parseLine(line, FALLBACK_SESSION_ID));

    // All lines should parse (no nulls since all fixture lines are valid)
    expect(results.every((r) => r !== null)).toBe(true);
    expect(results).toHaveLength(7);
  });

  it('should extract correct types from all fixture events', () => {
    const results = fixtureLines.map((line) => parseLine(line, FALLBACK_SESSION_ID));
    const types = results.map((r) => r!.type);

    expect(types).toEqual([
      'file-history-snapshot',
      'user',
      'assistant',
      'assistant',
      'progress',
      'queue-operation',
      'system',
    ]);
  });

  it('should extract timestamps from all fixture events', () => {
    const results = fixtureLines.map((line) => parseLine(line, FALLBACK_SESSION_ID));

    for (const result of results) {
      expect(result!.timestamp).toBeTruthy();
      // All timestamps should be valid ISO strings
      const date = new Date(result!.timestamp);
      expect(date.toString()).not.toBe('Invalid Date');
    }
  });
});
