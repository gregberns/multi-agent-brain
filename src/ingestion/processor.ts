// ─── Ingestion Processor ─────────────────────────────────────────────────────
// Orchestrates the file watcher, parser, status tracker, and database.
// This is the glue that connects all ingestion modules.

import { ClaudeLogWatcher, extractSessionId } from './watcher.js';
import { AgentStatusTracker, type AgentStatusUpdate } from './status.js';
import { parseLine, type ParsedEvent } from './parser.js';
import { sessionRepository, type SessionRow } from '../db/repositories/sessions.js';
import { eventRepository, type EventRow } from '../db/repositories/events.js';
import { agentStatusRepository, type AgentStatusRow } from '../db/repositories/agent-status.js';
import type { Database } from '../db/connection.js';
import { logger } from '../shared/logger.js';

// ── Configuration ───────────────────────────────────────────────────────────

/** Interval for checking idle agents (30 seconds) */
const IDLE_CHECK_INTERVAL_MS = 30_000;

// ── Dependencies ────────────────────────────────────────────────────────────

export interface ProcessorDeps {
  db: Database;
  claudeDir: string;
}

// ── Conversion helpers ──────────────────────────────────────────────────────

/** Convert a ParsedEvent into an EventRow suitable for database insertion. */
export function parsedEventToEventRow(event: ParsedEvent): EventRow {
  return {
    session_id: event.sessionId,
    event_type: event.type,
    uuid: event.uuid,
    parent_uuid: event.parentUuid,
    timestamp: event.timestamp,
    model: event.model,
    content_text: event.contentText,
    tool_name: event.toolName,
    token_input: event.tokenInput,
    token_output: event.tokenOutput,
    raw: JSON.stringify(event.raw),
  };
}

/** Convert an AgentStatusUpdate into an AgentStatusRow suitable for database insertion. */
export function statusUpdateToAgentStatusRow(update: AgentStatusUpdate): AgentStatusRow {
  return {
    session_id: update.sessionId,
    project_path: update.projectPath,
    status: update.status,
    last_activity: update.lastActivity,
    current_task: update.currentTask,
    model: update.model,
    slug: update.slug,
    git_branch: update.gitBranch,
    total_input_tokens: update.totalInputTokens,
    total_output_tokens: update.totalOutputTokens,
  };
}

// ── Processor ───────────────────────────────────────────────────────────────

/**
 * Orchestrates ingestion of Claude JSONL logs into the database.
 *
 * Connects the file watcher (which detects new/changed files),
 * the parser (which converts raw lines to structured events),
 * the status tracker (which derives agent state from events),
 * and the database repositories (which persist everything).
 */
export class IngestionProcessor {
  private watcher: ClaudeLogWatcher;
  private statusTracker: AgentStatusTracker;
  private db: Database;
  private idleCheckInterval: ReturnType<typeof setInterval> | null = null;

  constructor(deps: ProcessorDeps) {
    this.db = deps.db;
    this.statusTracker = new AgentStatusTracker();

    this.watcher = new ClaudeLogWatcher({
      claudeDir: deps.claudeDir,
      onNewFile: (filePath, sessionId) => this.handleNewFile(filePath, sessionId),
      onNewLines: (filePath, lines, sessionId) => this.handleNewLines(filePath, lines, sessionId),
    });
  }

  /** Start the file watcher and idle-check interval. */
  async start(): Promise<void> {
    await this.watcher.start();

    this.idleCheckInterval = setInterval(() => {
      this.handleIdleCheck();
    }, IDLE_CHECK_INTERVAL_MS);

    logger.info('Ingestion processor started');
  }

  /** Stop the file watcher and clear the idle-check interval. */
  async stop(): Promise<void> {
    if (this.idleCheckInterval !== null) {
      clearInterval(this.idleCheckInterval);
      this.idleCheckInterval = null;
    }

    await this.watcher.stop();

    logger.info('Ingestion processor stopped');
  }

  /** Expose the status tracker for external querying. */
  getStatusTracker(): AgentStatusTracker {
    return this.statusTracker;
  }

  /**
   * Handle a newly discovered JSONL file.
   * Creates a session record in the database with initial values.
   */
  handleNewFile(filePath: string, sessionId: string): Promise<void> {
    const now = new Date().toISOString();

    const session: SessionRow = {
      session_id: sessionId,
      project_path: '',
      cwd: null,
      git_branch: null,
      slug: null,
      version: null,
      started_at: now,
      last_event_at: now,
      status: 'active',
      event_count: 0,
      jsonl_path: filePath,
      file_offset: 0,
    };

    sessionRepository.upsertSession(this.db, session);
    logger.info({ sessionId, filePath }, 'New session created');

    return Promise.resolve();
  }

  /**
   * Handle new lines appended to a JSONL file.
   * Parses lines, inserts events, updates status tracker, and persists state.
   */
  handleNewLines(filePath: string, lines: string[], sessionId: string): Promise<void> {
    // Parse all lines, filtering out nulls
    const parsedEvents: ParsedEvent[] = [];
    for (const line of lines) {
      const event = parseLine(line, sessionId);
      if (event !== null) {
        parsedEvents.push(event);
      }
    }

    if (parsedEvents.length === 0) {
      return Promise.resolve();
    }

    // Convert to event rows and batch insert
    const eventRows = parsedEvents.map(parsedEventToEventRow);
    eventRepository.insertEvents(this.db, eventRows);

    // Process each event through the status tracker and persist
    let latestStatus: AgentStatusUpdate | null = null;
    for (const event of parsedEvents) {
      latestStatus = this.statusTracker.processEvent(event);
    }

    // Persist the latest agent status to the database
    if (latestStatus !== null) {
      const statusRow = statusUpdateToAgentStatusRow(latestStatus);
      agentStatusRepository.upsertAgentStatus(this.db, statusRow);
    }

    // Update session metadata
    const lastEvent = parsedEvents[parsedEvents.length - 1];
    const session = sessionRepository.getSession(this.db, sessionId);
    if (session) {
      // Build updated session fields from parsed events
      const updatedSession: SessionRow = {
        ...session,
        last_event_at: lastEvent.timestamp,
        event_count: session.event_count + parsedEvents.length,
        status: latestStatus?.status ?? session.status,
      };

      // Update with richer data from events if available
      for (const event of parsedEvents) {
        if (event.cwd) updatedSession.cwd = event.cwd;
        if (event.cwd) updatedSession.project_path = event.cwd;
        if (event.gitBranch) updatedSession.git_branch = event.gitBranch;
        if (event.slug) updatedSession.slug = event.slug;
        if (event.version) updatedSession.version = event.version;
      }

      sessionRepository.upsertSession(this.db, updatedSession);
    }

    logger.debug(
      { sessionId, lineCount: lines.length, eventCount: parsedEvents.length },
      'Processed new lines',
    );

    return Promise.resolve();
  }

  /**
   * Check for idle agents and persist any status changes.
   */
  handleIdleCheck(): void {
    const updates = this.statusTracker.checkForIdleAgents();

    for (const update of updates) {
      const statusRow = statusUpdateToAgentStatusRow(update);
      agentStatusRepository.upsertAgentStatus(this.db, statusRow);

      // Also update the session status
      sessionRepository.updateSessionStatus(
        this.db,
        update.sessionId,
        update.status,
        update.lastActivity,
      );

      logger.debug(
        { sessionId: update.sessionId, status: update.status },
        'Agent status changed via idle check',
      );
    }
  }
}
