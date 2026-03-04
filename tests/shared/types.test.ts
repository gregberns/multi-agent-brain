import { describe, it, expect } from 'vitest';
import type {
  ClaudeEvent,
  UserEvent,
  AssistantEvent,
  ProgressEvent,
  FileHistorySnapshotEvent,
  ToolResultEvent,
  Session,
  AgentStatus,
  Embedding,
} from '../../src/shared/types.js';

describe('ClaudeEvent types', () => {
  it('should accept a valid UserEvent', () => {
    const event: UserEvent = {
      type: 'user',
      uuid: 'abc-123',
      timestamp: '2025-01-01T00:00:00Z',
      sessionId: 'session-1',
      cwd: '/home/user/project',
      gitBranch: 'main',
      version: '1.0.0',
      parentUuid: 'parent-uuid',
      message: {
        role: 'user',
        content: 'Hello, Claude!',
      },
    };

    expect(event.type).toBe('user');
    expect(event.message.role).toBe('user');
    expect(typeof event.message.content).toBe('string');
  });

  it('should accept a valid AssistantEvent', () => {
    const event: AssistantEvent = {
      type: 'assistant',
      uuid: 'def-456',
      timestamp: '2025-01-01T00:00:01Z',
      sessionId: 'session-1',
      requestId: 'req-1',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Here is my response.' },
          {
            type: 'tool_use',
            id: 'tool-1',
            name: 'Read',
            input: { file_path: '/tmp/test.txt' },
          },
        ],
        model: 'claude-sonnet-4-20250514',
        usage: {
          input_tokens: 100,
          output_tokens: 50,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 80,
        },
      },
    };

    expect(event.type).toBe('assistant');
    expect(event.message.role).toBe('assistant');
    expect(Array.isArray(event.message.content)).toBe(true);
    expect(event.message.content).toHaveLength(2);
    expect(event.message.content[0].type).toBe('text');
    expect(event.message.content[1].type).toBe('tool_use');
  });

  it('should accept a valid ProgressEvent', () => {
    const event: ProgressEvent = {
      type: 'progress',
      uuid: 'ghi-789',
      timestamp: '2025-01-01T00:00:02Z',
      sessionId: 'session-1',
      data: {
        type: 'hook_progress',
        toolUseID: 'tool-1',
        progress: 50,
      },
    };

    expect(event.type).toBe('progress');
    expect(event.data.type).toBe('hook_progress');
  });

  it('should accept a valid FileHistorySnapshotEvent', () => {
    const event: FileHistorySnapshotEvent = {
      type: 'file-history-snapshot',
      uuid: 'jkl-012',
      timestamp: '2025-01-01T00:00:03Z',
      sessionId: 'session-1',
      messageId: 'msg-1',
      snapshot: {
        '/tmp/test.txt': { hash: 'abc123', size: 100 },
      },
    };

    expect(event.type).toBe('file-history-snapshot');
    expect(event.snapshot).toBeDefined();
  });

  it('should accept a valid ToolResultEvent', () => {
    const event: ToolResultEvent = {
      type: 'tool_result',
      uuid: 'mno-345',
      timestamp: '2025-01-01T00:00:04Z',
      sessionId: 'session-1',
      parentUuid: 'def-456',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'tool-1',
            content: 'File contents here',
          },
        ],
      },
    };

    expect(event.type).toBe('tool_result');
    expect(event.message.content[0].type).toBe('tool_result');
  });

  it('should work as a discriminated union', () => {
    const events: ClaudeEvent[] = [
      {
        type: 'user',
        uuid: '1',
        timestamp: '2025-01-01T00:00:00Z',
        sessionId: 's1',
        message: { role: 'user', content: 'Hello' },
      },
      {
        type: 'assistant',
        uuid: '2',
        timestamp: '2025-01-01T00:00:01Z',
        sessionId: 's1',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Hi' }],
        },
      },
    ];

    // Type narrowing should work
    for (const event of events) {
      switch (event.type) {
        case 'user':
          expect(typeof event.message.content).toBe('string');
          break;
        case 'assistant':
          expect(Array.isArray(event.message.content)).toBe(true);
          break;
        case 'progress':
          expect(event.data).toBeDefined();
          break;
        case 'file-history-snapshot':
          expect(event.snapshot).toBeDefined();
          break;
        case 'tool_result':
          expect(event.message.content[0].type).toBe('tool_result');
          break;
      }
    }

    expect(events).toHaveLength(2);
  });

  it('should parse sample JSONL data into types', () => {
    const jsonlLines = [
      '{"type":"user","uuid":"u1","timestamp":"2025-01-01T00:00:00Z","sessionId":"s1","cwd":"/home/user","message":{"role":"user","content":"What files are here?"}}',
      '{"type":"assistant","uuid":"a1","timestamp":"2025-01-01T00:00:01Z","sessionId":"s1","requestId":"r1","message":{"role":"assistant","content":[{"type":"text","text":"Let me check."},{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}],"model":"claude-sonnet-4-20250514","usage":{"input_tokens":150,"output_tokens":30}}}',
    ];

    const events: ClaudeEvent[] = jsonlLines.map((line) => JSON.parse(line) as ClaudeEvent);

    expect(events).toHaveLength(2);
    expect(events[0].type).toBe('user');
    expect(events[1].type).toBe('assistant');

    if (events[0].type === 'user') {
      expect(events[0].message.content).toBe('What files are here?');
    }

    if (events[1].type === 'assistant') {
      expect(events[1].message.content).toHaveLength(2);
      expect(events[1].message.model).toBe('claude-sonnet-4-20250514');
    }
  });
});

describe('Domain types', () => {
  it('should accept a valid Session', () => {
    const session: Session = {
      id: 'session-1',
      projectPath: '/home/user/project',
      sessionFile: '/home/user/.claude/projects/project/session.jsonl',
      gitBranch: 'main',
      startedAt: new Date('2025-01-01'),
      lastActivityAt: new Date('2025-01-01'),
      eventCount: 10,
      status: 'active',
    };

    expect(session.status).toBe('active');
    expect(session.eventCount).toBe(10);
  });

  it('should accept a valid AgentStatus', () => {
    const status: AgentStatus = {
      sessionId: 'session-1',
      projectPath: '/home/user/project',
      gitBranch: 'main',
      model: 'claude-sonnet-4-20250514',
      lastActivity: new Date(),
      status: 'active',
      currentToolUse: 'Bash',
      totalInputTokens: 5000,
      totalOutputTokens: 1000,
    };

    expect(status.status).toBe('active');
    expect(status.totalInputTokens).toBe(5000);
  });

  it('should accept a valid Embedding', () => {
    const embedding: Embedding = {
      id: 'emb-1',
      sessionId: 'session-1',
      content: 'Some text to embed',
      vector: [0.1, 0.2, 0.3],
      metadata: { source: 'conversation' },
      createdAt: new Date(),
    };

    expect(embedding.vector).toHaveLength(3);
    expect(embedding.metadata.source).toBe('conversation');
  });
});
