import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, appendFile, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { extractSessionId, ClaudeLogWatcher } from '../../src/ingestion/watcher.js';

describe('extractSessionId', () => {
  it('should extract session ID from a JSONL filename', () => {
    expect(
      extractSessionId('/Users/greg/.claude/projects/myproject/4421328f-737f-4ac0-aada-21cd78077440.jsonl'),
    ).toBe('4421328f-737f-4ac0-aada-21cd78077440');
  });

  it('should handle filenames without path', () => {
    expect(extractSessionId('abc-123.jsonl')).toBe('abc-123');
  });

  it('should handle deeply nested paths', () => {
    expect(
      extractSessionId('/a/b/c/d/e/session-id.jsonl'),
    ).toBe('session-id');
  });
});

describe('ClaudeLogWatcher integration', () => {
  let tmpDir: string;
  let projectsDir: string;
  let projectDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'watcher-test-'));
    projectsDir = path.join(tmpDir, 'projects');
    projectDir = path.join(projectsDir, '-test-project');
    await mkdir(projectDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  /**
   * Helper to wait for a condition with polling, to avoid brittle fixed delays.
   */
  async function waitFor(
    condition: () => boolean,
    timeoutMs = 5000,
    pollMs = 50,
  ): Promise<void> {
    const start = Date.now();
    while (!condition()) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`waitFor timed out after ${timeoutMs}ms`);
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }

  it('should detect new JSONL files and read their content', async () => {
    const newFileEvents: Array<{ filePath: string; sessionId: string }> = [];
    const lineEvents: Array<{ filePath: string; lines: string[]; sessionId: string }> = [];

    const watcher = new ClaudeLogWatcher({
      claudeDir: tmpDir,
      onNewFile: async (filePath, sessionId) => {
        newFileEvents.push({ filePath, sessionId });
      },
      onNewLines: async (filePath, lines, sessionId) => {
        lineEvents.push({ filePath, lines, sessionId });
      },
    });

    // Create a JSONL file before starting the watcher
    const sessionFile = path.join(projectDir, 'session-001.jsonl');
    await writeFile(
      sessionFile,
      '{"type":"user","uuid":"u1","timestamp":"2026-01-01T00:00:00Z","sessionId":"session-001","message":{"role":"user","content":"Hello"}}\n',
    );

    await watcher.start();

    // Wait for chokidar to process the existing file
    await waitFor(() => newFileEvents.length >= 1);

    expect(newFileEvents[0].sessionId).toBe('session-001');

    // Wait for lines to be read
    await waitFor(() => lineEvents.length >= 1);

    expect(lineEvents[0].lines.length).toBeGreaterThanOrEqual(1);
    expect(lineEvents[0].sessionId).toBe('session-001');

    // The watched files list should include our file
    const watched = watcher.getWatchedFiles();
    expect(watched).toContain(sessionFile);

    await watcher.stop();
  }, 10000);

  it('should detect appended content to existing files', async () => {
    const lineEvents: Array<{ filePath: string; lines: string[]; sessionId: string }> = [];

    const sessionFile = path.join(projectDir, 'session-002.jsonl');
    await writeFile(
      sessionFile,
      '{"type":"user","uuid":"u1","timestamp":"2026-01-01T00:00:00Z","sessionId":"session-002","message":{"role":"user","content":"Initial"}}\n',
    );

    const watcher = new ClaudeLogWatcher({
      claudeDir: tmpDir,
      onNewFile: async () => {},
      onNewLines: async (filePath, lines, sessionId) => {
        lineEvents.push({ filePath, lines, sessionId });
      },
    });

    await watcher.start();

    // Wait for initial scan to complete
    await waitFor(() => lineEvents.length >= 1);

    const initialLineCount = lineEvents.length;

    // Append new content
    await appendFile(
      sessionFile,
      '{"type":"assistant","uuid":"a1","timestamp":"2026-01-01T00:00:01Z","sessionId":"session-002","message":{"role":"assistant","content":[{"type":"text","text":"Response"}]}}\n',
    );

    // Wait for chokidar to detect the change
    await waitFor(() => lineEvents.length > initialLineCount);

    // Find the event that contains the appended line
    const appendedEvents = lineEvents.slice(initialLineCount);
    const hasAppendedLine = appendedEvents.some((event) =>
      event.lines.some((line) => line.includes('Response')),
    );
    expect(hasAppendedLine).toBe(true);

    await watcher.stop();
  }, 10000);

  it('should handle file deletion gracefully', async () => {
    const sessionFile = path.join(projectDir, 'session-003.jsonl');
    await writeFile(
      sessionFile,
      '{"type":"user","uuid":"u1","timestamp":"2026-01-01T00:00:00Z","sessionId":"session-003","message":{"role":"user","content":"To be deleted"}}\n',
    );

    const watcher = new ClaudeLogWatcher({
      claudeDir: tmpDir,
      onNewFile: async () => {},
      onNewLines: async () => {},
    });

    await watcher.start();

    // Wait for file to be tracked
    await waitFor(() => watcher.getWatchedFiles().includes(sessionFile));

    // Delete the file
    await unlink(sessionFile);

    // Wait for watcher to process the deletion
    await waitFor(() => !watcher.getWatchedFiles().includes(sessionFile));

    expect(watcher.getWatchedFiles()).not.toContain(sessionFile);

    await watcher.stop();
  }, 10000);

  it('should handle multiple files in the same project', async () => {
    const newFileEvents: string[] = [];

    const watcher = new ClaudeLogWatcher({
      claudeDir: tmpDir,
      onNewFile: async (_filePath, sessionId) => {
        newFileEvents.push(sessionId);
      },
      onNewLines: async () => {},
    });

    await watcher.start();

    // Create multiple files after watcher is started
    await writeFile(
      path.join(projectDir, 'session-a.jsonl'),
      '{"type":"user","uuid":"u1","timestamp":"2026-01-01T00:00:00Z","sessionId":"session-a","message":{"role":"user","content":"A"}}\n',
    );

    await writeFile(
      path.join(projectDir, 'session-b.jsonl'),
      '{"type":"user","uuid":"u2","timestamp":"2026-01-01T00:00:00Z","sessionId":"session-b","message":{"role":"user","content":"B"}}\n',
    );

    await waitFor(() => newFileEvents.includes('session-a') && newFileEvents.includes('session-b'));

    expect(newFileEvents).toContain('session-a');
    expect(newFileEvents).toContain('session-b');

    await watcher.stop();
  }, 10000);

  it('should stop watching after stop() is called', async () => {
    const watcher = new ClaudeLogWatcher({
      claudeDir: tmpDir,
      onNewFile: async () => {},
      onNewLines: async () => {},
    });

    await watcher.start();
    await watcher.stop();

    // After stop, watched files should be cleared
    expect(watcher.getWatchedFiles()).toEqual([]);
  });

  it('should only track .jsonl files, not other files', async () => {
    const newFileEvents: string[] = [];

    const watcher = new ClaudeLogWatcher({
      claudeDir: tmpDir,
      onNewFile: async (_filePath, sessionId) => {
        newFileEvents.push(sessionId);
      },
      onNewLines: async () => {},
    });

    await watcher.start();

    // Create a .jsonl file and a .txt file
    await writeFile(
      path.join(projectDir, 'session-x.jsonl'),
      '{"type":"user","uuid":"u1","timestamp":"2026-01-01T00:00:00Z","message":{"role":"user","content":"X"}}\n',
    );

    await writeFile(
      path.join(projectDir, 'notes.txt'),
      'This is not a JSONL file\n',
    );

    await waitFor(() => newFileEvents.includes('session-x'));

    // Only the jsonl file should be tracked
    expect(newFileEvents).toContain('session-x');
    expect(newFileEvents).not.toContain('notes');

    await watcher.stop();
  }, 10000);
});
