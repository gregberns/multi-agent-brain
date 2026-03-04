import { describe, it, expect, beforeEach } from 'vitest';
import { AgentStatusTracker, decodeProjectPath } from '../../src/ingestion/status.js';
import { parseLine } from '../../src/ingestion/parser.js';
import type { ParsedEvent } from '../../src/ingestion/parser.js';

const SESSION_ID = '4421328f-737f-4ac0-aada-21cd78077440';

function makeUserEvent(overrides: Partial<ParsedEvent> = {}): ParsedEvent {
  return {
    type: 'user',
    uuid: 'user-001',
    sessionId: SESSION_ID,
    parentUuid: null,
    timestamp: new Date().toISOString(),
    contentText: 'Hello',
    model: null,
    toolName: null,
    tokenInput: null,
    tokenOutput: null,
    slug: null,
    cwd: '/Users/greg/github/multi-agent-brain',
    gitBranch: 'main',
    version: '2.1.66',
    raw: { type: 'user' },
    ...overrides,
  };
}

function makeAssistantEvent(overrides: Partial<ParsedEvent> = {}): ParsedEvent {
  return {
    type: 'assistant',
    uuid: 'asst-001',
    sessionId: SESSION_ID,
    parentUuid: 'user-001',
    timestamp: new Date().toISOString(),
    contentText: "I'll help you.",
    model: 'claude-opus-4-6',
    toolName: null,
    tokenInput: 100,
    tokenOutput: 50,
    slug: null,
    cwd: null,
    gitBranch: null,
    version: null,
    raw: { type: 'assistant' },
    ...overrides,
  };
}

function makeToolUseEvent(overrides: Partial<ParsedEvent> = {}): ParsedEvent {
  return {
    type: 'assistant',
    uuid: 'asst-002',
    sessionId: SESSION_ID,
    parentUuid: 'asst-001',
    timestamp: new Date().toISOString(),
    contentText: null,
    model: 'claude-opus-4-6',
    toolName: 'Read',
    tokenInput: 150,
    tokenOutput: 30,
    slug: 'cheeky-waddling-spark',
    cwd: null,
    gitBranch: null,
    version: null,
    raw: { type: 'assistant' },
    ...overrides,
  };
}

function makeSystemEvent(overrides: Partial<ParsedEvent> = {}): ParsedEvent {
  return {
    type: 'system',
    uuid: 'sys-001',
    sessionId: SESSION_ID,
    parentUuid: null,
    timestamp: new Date().toISOString(),
    contentText: 'system: turn_duration',
    model: null,
    toolName: null,
    tokenInput: null,
    tokenOutput: null,
    slug: null,
    cwd: null,
    gitBranch: null,
    version: null,
    raw: { type: 'system', subtype: 'turn_duration', durationMs: 175640 },
    ...overrides,
  };
}

describe('AgentStatusTracker', () => {
  let tracker: AgentStatusTracker;

  beforeEach(() => {
    tracker = new AgentStatusTracker();
  });

  describe('processEvent', () => {
    it('should create an active status on first event', () => {
      const event = makeUserEvent();
      const status = tracker.processEvent(event);

      expect(status.sessionId).toBe(SESSION_ID);
      expect(status.status).toBe('active');
      expect(status.projectPath).toBe('/Users/greg/github/multi-agent-brain');
      expect(status.gitBranch).toBe('main');
    });

    it('should track model from assistant events', () => {
      tracker.processEvent(makeUserEvent());
      const status = tracker.processEvent(makeAssistantEvent());

      expect(status.model).toBe('claude-opus-4-6');
    });

    it('should accumulate token usage', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeAssistantEvent({ tokenInput: 100, tokenOutput: 50 }));
      const status = tracker.processEvent(
        makeAssistantEvent({ uuid: 'asst-003', tokenInput: 200, tokenOutput: 100 }),
      );

      expect(status.totalInputTokens).toBe(300);
      expect(status.totalOutputTokens).toBe(150);
    });

    it('should track current task from tool names', () => {
      tracker.processEvent(makeUserEvent());
      const status = tracker.processEvent(makeToolUseEvent());

      expect(status.currentTask).toBe('Read');
    });

    it('should update current task on subsequent tool uses', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeToolUseEvent({ toolName: 'Read' }));
      const status = tracker.processEvent(makeToolUseEvent({ toolName: 'Bash' }));

      expect(status.currentTask).toBe('Bash');
    });

    it('should track slug from events', () => {
      tracker.processEvent(makeUserEvent());
      const status = tracker.processEvent(makeToolUseEvent({ slug: 'cheeky-waddling-spark' }));

      expect(status.slug).toBe('cheeky-waddling-spark');
    });

    it('should track gitBranch from events', () => {
      const status = tracker.processEvent(makeUserEvent({ gitBranch: 'feature-branch' }));

      expect(status.gitBranch).toBe('feature-branch');
    });

    it('should mark session as closed on system turn_duration event', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeAssistantEvent());
      const status = tracker.processEvent(makeSystemEvent());

      expect(status.status).toBe('closed');
    });

    it('should reopen a closed session on new user event', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeSystemEvent());

      // Session is closed
      let status = tracker.getStatus(SESSION_ID)!;
      expect(status.status).toBe('closed');

      // New user event reopens it
      status = tracker.processEvent(makeUserEvent({ uuid: 'user-002' }));
      expect(status.status).toBe('active');
    });

    it('should reopen a closed session on new assistant event', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeSystemEvent());

      const status = tracker.processEvent(makeAssistantEvent({ uuid: 'asst-new' }));
      expect(status.status).toBe('active');
    });

    it('should not reopen a closed session on progress events', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeSystemEvent());

      const progressEvent: ParsedEvent = {
        type: 'progress',
        uuid: 'prog-001',
        sessionId: SESSION_ID,
        parentUuid: null,
        timestamp: new Date().toISOString(),
        contentText: 'progress: hook_progress',
        model: null,
        toolName: null,
        tokenInput: null,
        tokenOutput: null,
        slug: null,
        cwd: null,
        gitBranch: null,
        version: null,
        raw: { type: 'progress', data: { type: 'hook_progress' } },
      };

      tracker.processEvent(progressEvent);
      const status = tracker.getStatus(SESSION_ID)!;
      expect(status.status).toBe('closed');
    });

    it('should update lastActivity timestamp', () => {
      const t1 = '2026-03-04T09:22:44.000Z';
      const t2 = '2026-03-04T09:22:45.000Z';

      tracker.processEvent(makeUserEvent({ timestamp: t1 }));
      const status = tracker.processEvent(makeAssistantEvent({ timestamp: t2 }));

      expect(status.lastActivity).toBe(t2);
    });

    it('should handle events with no cwd gracefully', () => {
      const event = makeUserEvent({ cwd: null });
      const status = tracker.processEvent(event);

      expect(status.projectPath).toBe('');
    });

    it('should update projectPath when cwd is available', () => {
      tracker.processEvent(makeUserEvent({ cwd: null }));
      const status = tracker.processEvent(makeUserEvent({ cwd: '/new/project/path' }));

      expect(status.projectPath).toBe('/new/project/path');
    });
  });

  describe('getStatus', () => {
    it('should return undefined for unknown sessions', () => {
      expect(tracker.getStatus('nonexistent')).toBeUndefined();
    });

    it('should return the current status for a known session', () => {
      tracker.processEvent(makeUserEvent());
      const status = tracker.getStatus(SESSION_ID);

      expect(status).toBeDefined();
      expect(status!.sessionId).toBe(SESSION_ID);
    });
  });

  describe('getAllStatuses', () => {
    it('should return empty array when no sessions tracked', () => {
      expect(tracker.getAllStatuses()).toEqual([]);
    });

    it('should return all tracked sessions', () => {
      tracker.processEvent(makeUserEvent({ sessionId: 'session-1' }));
      tracker.processEvent(makeUserEvent({ sessionId: 'session-2' }));

      const statuses = tracker.getAllStatuses();
      expect(statuses).toHaveLength(2);

      const ids = statuses.map((s) => s.sessionId);
      expect(ids).toContain('session-1');
      expect(ids).toContain('session-2');
    });
  });

  describe('checkForIdleAgents', () => {
    it('should mark agents as idle after threshold', () => {
      const oldTimestamp = '2026-03-04T09:20:00.000Z';
      tracker.processEvent(makeUserEvent({ timestamp: oldTimestamp }));

      // "Now" is 90 seconds after the event (past the 60s idle threshold)
      const now = new Date('2026-03-04T09:21:30.000Z').getTime();
      const idleAgents = tracker.checkForIdleAgents(60_000, 300_000, now);

      expect(idleAgents).toHaveLength(1);
      expect(idleAgents[0].status).toBe('idle');
      expect(idleAgents[0].sessionId).toBe(SESSION_ID);
    });

    it('should mark agents as closed after closed threshold', () => {
      const oldTimestamp = '2026-03-04T09:20:00.000Z';
      tracker.processEvent(makeUserEvent({ timestamp: oldTimestamp }));

      // "Now" is 6 minutes after the event (past the 5min closed threshold)
      const now = new Date('2026-03-04T09:26:00.000Z').getTime();
      const updated = tracker.checkForIdleAgents(60_000, 300_000, now);

      expect(updated).toHaveLength(1);
      expect(updated[0].status).toBe('closed');
    });

    it('should not return active agents', () => {
      const recentTimestamp = new Date().toISOString();
      tracker.processEvent(makeUserEvent({ timestamp: recentTimestamp }));

      const now = Date.now();
      const idleAgents = tracker.checkForIdleAgents(60_000, 300_000, now);

      expect(idleAgents).toHaveLength(0);
    });

    it('should not return already-closed agents', () => {
      tracker.processEvent(makeUserEvent());
      tracker.processEvent(makeSystemEvent()); // Closes the session

      const now = Date.now() + 600_000; // Way past any threshold
      const updated = tracker.checkForIdleAgents(60_000, 300_000, now);

      // Already closed, so not included in the update list
      expect(updated).toHaveLength(0);
    });

    it('should handle multiple sessions with different states', () => {
      const oldTime = '2026-03-04T09:00:00.000Z';
      const recentTime = new Date().toISOString();

      tracker.processEvent(makeUserEvent({ sessionId: 'old-session', timestamp: oldTime }));
      tracker.processEvent(
        makeUserEvent({ sessionId: 'recent-session', timestamp: recentTime }),
      );

      const now = Date.now();
      const idleAgents = tracker.checkForIdleAgents(60_000, 300_000, now);

      // Only the old session should be affected
      const idleIds = idleAgents.map((s) => s.sessionId);
      expect(idleIds).toContain('old-session');
      expect(idleIds).not.toContain('recent-session');
    });
  });

  describe('integration with parseLine', () => {
    it('should process real fixture data through the full pipeline', () => {
      const lines = [
        '{"parentUuid":null,"cwd":"/Users/greg/github/multi-agent-brain","sessionId":"session-abc","version":"2.1.66","gitBranch":"HEAD","type":"user","message":{"role":"user","content":"Help me"},"uuid":"u1","timestamp":"2026-03-04T09:22:44.000Z"}',
        '{"parentUuid":"u1","sessionId":"session-abc","message":{"model":"claude-opus-4-6","role":"assistant","content":[{"type":"text","text":"Sure!"}],"usage":{"input_tokens":100,"output_tokens":50}},"type":"assistant","uuid":"a1","timestamp":"2026-03-04T09:22:45.000Z"}',
        '{"parentUuid":"a1","sessionId":"session-abc","message":{"model":"claude-opus-4-6","role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}],"usage":{"input_tokens":200,"output_tokens":30}},"type":"assistant","uuid":"a2","timestamp":"2026-03-04T09:22:46.000Z","slug":"my-agent"}',
      ];

      for (const line of lines) {
        const event = parseLine(line, 'session-abc');
        if (event) {
          tracker.processEvent(event);
        }
      }

      const status = tracker.getStatus('session-abc')!;
      expect(status.status).toBe('active');
      expect(status.model).toBe('claude-opus-4-6');
      expect(status.totalInputTokens).toBe(300);
      expect(status.totalOutputTokens).toBe(80);
      expect(status.currentTask).toBe('Bash');
      expect(status.slug).toBe('my-agent');
      expect(status.gitBranch).toBe('HEAD');
      expect(status.projectPath).toBe('/Users/greg/github/multi-agent-brain');
    });
  });
});

describe('decodeProjectPath', () => {
  it('should decode simple encoded project paths', () => {
    // Note: decoding is lossy - dashes in directory names become path separators
    expect(decodeProjectPath('-Users-greg-github-project')).toBe(
      '/Users/greg/github/project',
    );
  });

  it('should handle paths without leading dash', () => {
    expect(decodeProjectPath('Users-greg-project')).toBe('Users/greg/project');
  });

  it('should handle single segment paths', () => {
    expect(decodeProjectPath('-tmp')).toBe('/tmp');
  });

  it('should document lossy behavior for paths with dashes', () => {
    // Dashes in original directory names are indistinguishable from separators
    // This is a known limitation - use cwd from events for reliable paths
    const decoded = decodeProjectPath('-Users-greg-github-multi-agent-brain');
    expect(decoded).toBe('/Users/greg/github/multi/agent/brain');
    // ^ This is wrong, but expected given the lossy encoding
  });
});
