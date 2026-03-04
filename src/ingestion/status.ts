// ─── Agent Status Tracker ────────────────────────────────────────────────────
// In-memory tracking of agent states derived from parsed events.
// No database, no side effects beyond internal state.

import type { ParsedEvent } from './parser.js';

/** Represents the current status of an agent session */
export interface AgentStatusUpdate {
  sessionId: string;
  projectPath: string;
  status: 'active' | 'idle' | 'closed';
  lastActivity: string; // ISO timestamp
  currentTask: string | null;
  model: string | null;
  slug: string | null;
  gitBranch: string | null;
  totalInputTokens: number;
  totalOutputTokens: number;
}

/** Default idle threshold: 60 seconds */
const DEFAULT_IDLE_THRESHOLD_MS = 60_000;

/** Default closed threshold: 5 minutes */
const DEFAULT_CLOSED_THRESHOLD_MS = 5 * 60_000;

/**
 * Decode a project path from the encoded directory name in the JSONL path.
 *
 * Claude encodes project paths by replacing '/' with '-'.
 * This is a lossy encoding: dashes within directory names become
 * indistinguishable from path separators. For reliable project path
 * resolution, use the `cwd` field from user events instead.
 *
 * This function simply replaces the encoded path as-is, which means
 * paths with dashes in directory names will not decode correctly.
 *
 * e.g., "-Users-greg-github-project" -> "/Users/greg/github/project"
 */
export function decodeProjectPath(encodedPath: string): string {
  // The encoded form starts with a dash representing the leading /
  // Each dash represents a path separator (lossy - original dashes are lost)
  if (encodedPath.startsWith('-')) {
    return '/' + encodedPath.slice(1).replace(/-/g, '/');
  }
  return encodedPath.replace(/-/g, '/');
}

/**
 * Tracks agent status in memory by processing a stream of ParsedEvents.
 */
export class AgentStatusTracker {
  private statuses: Map<string, AgentStatusUpdate> = new Map();
  private closedSessions: Set<string> = new Set();

  constructor() {}

  /**
   * Process a parsed event and return the updated status for the session.
   */
  processEvent(event: ParsedEvent): AgentStatusUpdate {
    const sessionId = event.sessionId;

    // Get or create the status entry
    let status = this.statuses.get(sessionId);
    if (!status) {
      // Derive projectPath from cwd if available, otherwise use empty string
      const projectPath = event.cwd ?? '';

      status = {
        sessionId,
        projectPath,
        status: 'active',
        lastActivity: event.timestamp,
        currentTask: null,
        model: null,
        slug: null,
        gitBranch: null,
        totalInputTokens: 0,
        totalOutputTokens: 0,
      };
      this.statuses.set(sessionId, status);
    }

    // Update last activity
    status.lastActivity = event.timestamp;

    // Check for system turn_duration event -> session closed
    if (event.type === 'system') {
      const subtype = (event.raw as Record<string, unknown>).subtype;
      if (subtype === 'turn_duration') {
        status.status = 'closed';
        this.closedSessions.add(sessionId);
        return status;
      }
    }

    // If this session was previously marked closed, don't reopen it
    // (unless a new user/assistant event arrives, which means a new turn)
    if (this.closedSessions.has(sessionId) && event.type !== 'user' && event.type !== 'assistant') {
      return status;
    }

    // A new user or assistant event re-activates a closed session
    if (this.closedSessions.has(sessionId) && (event.type === 'user' || event.type === 'assistant')) {
      this.closedSessions.delete(sessionId);
    }

    // Mark active
    status.status = 'active';

    // Update projectPath from cwd if we get a better one
    if (event.cwd) {
      status.projectPath = event.cwd;
    }

    // Update model if present
    if (event.model) {
      status.model = event.model;
    }

    // Update slug if present
    if (event.slug) {
      status.slug = event.slug;
    }

    // Update gitBranch if present
    if (event.gitBranch) {
      status.gitBranch = event.gitBranch;
    }

    // Accumulate tokens
    if (event.tokenInput !== null) {
      status.totalInputTokens += event.tokenInput;
    }
    if (event.tokenOutput !== null) {
      status.totalOutputTokens += event.tokenOutput;
    }

    // Update current task from tool names
    if (event.toolName) {
      status.currentTask = event.toolName;
    } else if (event.type === 'progress') {
      // Progress events may carry tool info
      const data = (event.raw as Record<string, unknown>).data as Record<string, unknown> | undefined;
      if (data && typeof data.type === 'string') {
        status.currentTask = data.type;
      }
    }

    return status;
  }

  /**
   * Get the current status of a specific session.
   */
  getStatus(sessionId: string): AgentStatusUpdate | undefined {
    return this.statuses.get(sessionId);
  }

  /**
   * Get all tracked agent statuses.
   */
  getAllStatuses(): AgentStatusUpdate[] {
    return Array.from(this.statuses.values());
  }

  /**
   * Check for agents that have been idle (no activity within the threshold)
   * and update their status accordingly.
   *
   * @param idleThresholdMs - Time in ms after which an agent is considered idle (default: 60s)
   * @param closedThresholdMs - Time in ms after which an idle agent is considered closed (default: 5min)
   * @param now - Current time for comparison (default: Date.now())
   * @returns Array of status updates for agents that transitioned to idle or closed
   */
  checkForIdleAgents(
    idleThresholdMs: number = DEFAULT_IDLE_THRESHOLD_MS,
    closedThresholdMs: number = DEFAULT_CLOSED_THRESHOLD_MS,
    now: number = Date.now(),
  ): AgentStatusUpdate[] {
    const updated: AgentStatusUpdate[] = [];

    for (const status of this.statuses.values()) {
      // Skip already-closed sessions
      if (status.status === 'closed') continue;

      const lastActivityTime = new Date(status.lastActivity).getTime();
      const elapsed = now - lastActivityTime;

      if (elapsed >= closedThresholdMs) {
        status.status = 'closed';
        this.closedSessions.add(status.sessionId);
        updated.push(status);
      } else if (elapsed >= idleThresholdMs) {
        status.status = 'idle';
        updated.push(status);
      }
    }

    return updated;
  }
}
