// ─── Claude Log File Watcher ─────────────────────────────────────────────────
// Monitors JSONL files in the Claude projects directory using chokidar.
// Tracks file offsets to efficiently read only new lines.

import { watch, type FSWatcher } from 'chokidar';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { logger } from '../shared/logger.js';

/** Options for constructing a ClaudeLogWatcher */
export interface WatcherOptions {
  /** Root claude directory, e.g. /Users/greg/.claude */
  claudeDir: string;

  /** Callback invoked when new lines are appended to a watched file */
  onNewLines: (filePath: string, lines: string[], sessionId: string) => Promise<void>;

  /** Callback invoked when a new JSONL file is discovered */
  onNewFile: (filePath: string, sessionId: string) => Promise<void>;
}

/**
 * Extract the session ID from a JSONL filename.
 * The filename format is `{session-id}.jsonl`.
 */
export function extractSessionId(filePath: string): string {
  const basename = path.basename(filePath, '.jsonl');
  return basename;
}

/**
 * Check if a file path is a JSONL file we should watch.
 */
function isJsonlFile(filePath: string): boolean {
  return filePath.endsWith('.jsonl');
}

/**
 * Read new lines from a file starting at the given byte offset.
 * Returns the lines read and the new offset position.
 */
async function readNewLines(
  filePath: string,
  fromOffset: number,
): Promise<{ lines: string[]; newOffset: number }> {
  let fileHandle;
  try {
    fileHandle = await open(filePath, 'r');
    const fileStat = await fileHandle.stat();
    const fileSize = fileStat.size;

    // File was truncated or replaced - reset to beginning
    if (fileSize < fromOffset) {
      fromOffset = 0;
    }

    // Nothing new to read
    if (fileSize === fromOffset) {
      return { lines: [], newOffset: fromOffset };
    }

    const bytesToRead = fileSize - fromOffset;
    const buffer = Buffer.alloc(bytesToRead);
    await fileHandle.read(buffer, 0, bytesToRead, fromOffset);

    const content = buffer.toString('utf-8');
    const rawLines = content.split('\n');

    // Filter out empty lines (the last element after splitting on newline is often empty)
    const lines = rawLines.filter((line) => line.trim() !== '');

    return { lines, newOffset: fileSize };
  } finally {
    await fileHandle?.close();
  }
}

/**
 * Watches Claude JSONL log files for changes and new file creation.
 * Efficiently tracks byte offsets per file to only process new content.
 *
 * Watches the `{claudeDir}/projects` directory recursively and filters
 * for `.jsonl` files in event handlers (chokidar v4 does not support
 * glob-based watch patterns).
 */
export class ClaudeLogWatcher {
  private watcher: FSWatcher | null = null;
  private fileOffsets: Map<string, number> = new Map();
  private options: WatcherOptions;
  private processing: Map<string, Promise<void>> = new Map();

  constructor(options: WatcherOptions) {
    this.options = options;
  }

  /**
   * Start watching for JSONL file changes.
   * Resolves once the initial scan is complete.
   */
  async start(): Promise<void> {
    const watchDir = path.join(this.options.claudeDir, 'projects');

    logger.info({ watchDir }, 'Starting Claude log watcher');

    return new Promise<void>((resolve, reject) => {
      this.watcher = watch(watchDir, {
        persistent: true,
        ignoreInitial: false,
      });

      this.watcher.on('add', (filePath: string) => {
        if (isJsonlFile(filePath)) {
          void this.handleNewFile(filePath);
        }
      });

      this.watcher.on('change', (filePath: string) => {
        if (isJsonlFile(filePath)) {
          void this.handleFileChange(filePath);
        }
      });

      this.watcher.on('unlink', (filePath: string) => {
        if (isJsonlFile(filePath)) {
          this.handleFileRemoved(filePath);
        }
      });

      this.watcher.on('error', (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Watcher error');
      });

      this.watcher.on('ready', () => {
        logger.info('Claude log watcher ready');
        resolve();
      });

      // Handle startup errors
      this.watcher.on('error', (error: unknown) => {
        if (!this.watcher) {
          reject(error);
        }
      });
    });
  }

  /**
   * Stop watching and clean up.
   */
  async stop(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    this.fileOffsets.clear();
    this.processing.clear();
  }

  /**
   * Get the list of currently watched file paths.
   */
  getWatchedFiles(): string[] {
    return Array.from(this.fileOffsets.keys());
  }

  /**
   * Handle a new file being discovered (add event).
   * Calls onNewFile, then processes all existing lines.
   */
  private async handleNewFile(filePath: string): Promise<void> {
    const sessionId = extractSessionId(filePath);

    logger.debug({ filePath, sessionId }, 'New JSONL file discovered');

    // Serialize processing per file to avoid concurrent reads
    const previousProcessing = this.processing.get(filePath) ?? Promise.resolve();
    const currentProcessing = previousProcessing.then(async () => {
      try {
        // Notify about new file
        await this.options.onNewFile(filePath, sessionId);

        // Initialize offset at 0 and read all existing content
        this.fileOffsets.set(filePath, 0);

        // Check the file still exists
        try {
          await stat(filePath);
        } catch {
          logger.debug({ filePath }, 'File no longer exists');
          this.fileOffsets.delete(filePath);
          return;
        }

        const { lines, newOffset } = await readNewLines(filePath, 0);
        this.fileOffsets.set(filePath, newOffset);

        if (lines.length > 0) {
          await this.options.onNewLines(filePath, lines, sessionId);
        }
      } catch (error) {
        logger.error({ filePath, error: (error as Error).message }, 'Error processing new file');
      }
    });

    this.processing.set(filePath, currentProcessing);
    await currentProcessing;
  }

  /**
   * Handle a file being modified (change event).
   * Reads from the last known offset to the end of the file.
   */
  private async handleFileChange(filePath: string): Promise<void> {
    const sessionId = extractSessionId(filePath);

    // Serialize processing per file
    const previousProcessing = this.processing.get(filePath) ?? Promise.resolve();
    const currentProcessing = previousProcessing.then(async () => {
      try {
        const currentOffset = this.fileOffsets.get(filePath) ?? 0;

        // Check the file still exists
        try {
          await stat(filePath);
        } catch {
          logger.debug({ filePath }, 'File no longer exists during change');
          this.fileOffsets.delete(filePath);
          return;
        }

        const { lines, newOffset } = await readNewLines(filePath, currentOffset);
        this.fileOffsets.set(filePath, newOffset);

        if (lines.length > 0) {
          await this.options.onNewLines(filePath, lines, sessionId);
        }
      } catch (error) {
        logger.error({ filePath, error: (error as Error).message }, 'Error processing file change');
      }
    });

    this.processing.set(filePath, currentProcessing);
    await currentProcessing;
  }

  /**
   * Handle a file being removed (unlink event).
   * Cleans up the tracked offset.
   */
  private handleFileRemoved(filePath: string): void {
    logger.debug({ filePath }, 'JSONL file removed');
    this.fileOffsets.delete(filePath);
    this.processing.delete(filePath);
  }
}
