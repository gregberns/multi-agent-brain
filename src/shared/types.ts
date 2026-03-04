// ─── Claude JSONL Event Types ────────────────────────────────────────────────

/** Text content block within a message */
export interface TextContent {
  type: 'text';
  text: string;
}

/** Tool use content block within a message */
export interface ToolUseContent {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** Tool result content block within a message */
export interface ToolResultContent {
  type: 'tool_result';
  tool_use_id: string;
  content: string | Array<{ type: string; text?: string }>;
  is_error?: boolean;
}

/** Content block - discriminated union */
export type ContentBlock = TextContent | ToolUseContent | ToolResultContent;

/** Token usage information */
export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

/** A user-type Claude event */
export interface UserEvent {
  type: 'user';
  uuid: string;
  timestamp: string;
  sessionId: string;
  cwd?: string;
  gitBranch?: string;
  version?: string;
  parentUuid?: string;
  message: {
    role: 'user';
    content: string;
  };
}

/** An assistant-type Claude event */
export interface AssistantEvent {
  type: 'assistant';
  uuid: string;
  timestamp: string;
  sessionId: string;
  parentUuid?: string;
  requestId?: string;
  message: {
    role: 'assistant';
    content: ContentBlock[];
    model?: string;
    usage?: TokenUsage;
  };
}

/** A progress-type Claude event */
export interface ProgressEvent {
  type: 'progress';
  uuid: string;
  timestamp: string;
  sessionId: string;
  data: {
    type: string;  // e.g. 'hook_progress'
    toolUseID?: string;
    [key: string]: unknown;
  };
}

/** A file-history-snapshot event */
export interface FileHistorySnapshotEvent {
  type: 'file-history-snapshot';
  uuid: string;
  timestamp: string;
  sessionId: string;
  messageId?: string;
  snapshot: Record<string, unknown>;
}

/** A tool result event */
export interface ToolResultEvent {
  type: 'tool_result';
  uuid: string;
  timestamp: string;
  sessionId: string;
  parentUuid?: string;
  message: {
    role: 'user';
    content: ToolResultContent[];
  };
}

/** Discriminated union of all Claude JSONL event types */
export type ClaudeEvent =
  | UserEvent
  | AssistantEvent
  | ProgressEvent
  | FileHistorySnapshotEvent
  | ToolResultEvent;

// ─── Domain Types ────────────────────────────────────────────────────────────

/** Represents an active or historical Claude session */
export interface Session {
  id: string;
  projectPath: string;
  sessionFile: string;
  gitBranch?: string;
  startedAt: Date;
  lastActivityAt: Date;
  eventCount: number;
  status: 'active' | 'idle' | 'closed';
}

/** Current status of an agent instance */
export interface AgentStatus {
  sessionId: string;
  projectPath: string;
  gitBranch?: string;
  model?: string;
  lastActivity: Date;
  status: 'active' | 'idle' | 'closed';
  currentToolUse?: string;
  totalInputTokens: number;
  totalOutputTokens: number;
}

/** A stored embedding vector with metadata */
export interface Embedding {
  id: string;
  sessionId: string;
  content: string;
  vector: number[];
  metadata: Record<string, unknown>;
  createdAt: Date;
}
