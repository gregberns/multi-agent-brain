# Implementation Roadmap

Ordered by impact and what's already partially built.

## Phase A: Wire What Exists (Low effort, high impact)

### A1. Embedding Pipeline Integration
**Status:** Infrastructure 100% built, 0% wired.

**Work:**
- Hook embedding pipeline into ingestion processor (queue events after DB write)
- Add background worker or inline processing for embedding generation
- Register `semantic_search` MCP tool in `src/mcp/server.ts`
- Update dashboard search page to offer semantic search option
- Document `OPENROUTER_API_KEY` setup

**Files:** `src/ingestion/processor.ts`, `src/mcp/server.ts`, `src/dashboard/routes.ts`

### A2. Agent Hierarchy
**Status:** Sub-agents discovered but shown flat.

**Work:**
- Migration 004: add `parent_session_id` to sessions table
- Parse parent/child relationships from JSONL file paths:
  - Parent: `{project}/{session-id}.jsonl`
  - Child: `{project}/{session-id}/subagents/agent-{id}.jsonl`
- Add `get_agent_tree` MCP tool
- Update dashboard status board to show hierarchy

**Files:** `migrations/004-agent-hierarchy.sql`, `src/db/repositories/sessions.ts`, `src/ingestion/processor.ts`, `src/mcp/server.ts`

---

## Phase B: Priority & Work Streams (Core coordination upgrade)

### B1. Work Streams
**Concept:** Group related tasks under a named priority with aggregate progress tracking.

**Schema:**
```sql
CREATE TABLE work_streams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',  -- critical/high/medium/low
  status TEXT NOT NULL DEFAULT 'active',     -- active/paused/completed/cancelled
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Add work_stream_id to tasks table
ALTER TABLE tasks ADD COLUMN work_stream_id TEXT REFERENCES work_streams(id);
```

**MCP tools:** `create_work_stream`, `list_work_streams`, `get_work_stream_status`

### B2. Priority Queue
**Concept:** Tasks processed in priority order. Long-running/background work pushed to low priority.

**Implementation:**
- Priority field already exists on tasks
- Add processing order: critical → high → medium → low
- Add `estimated_duration` field (short/medium/long)
- Long-duration tasks automatically get lower scheduling priority
- Dashboard shows tasks grouped by priority with progress bars

### B3. Completion Handlers
**Concept:** Define what happens when a task completes, at creation time.

**Schema:**
```sql
CREATE TABLE completion_handlers (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  trigger TEXT NOT NULL,            -- 'success' | 'failure' | 'always'
  action TEXT NOT NULL,             -- 'notify' | 'create_task' | 'run_review' | 'webhook'
  params TEXT,                      -- JSON blob
  executed_at TEXT,
  result TEXT,                      -- JSON blob
  created_at TEXT NOT NULL
);
```

**MCP tools:** `add_completion_handler` (on task create or after), `list_handlers`

**Example usage:**
```json
{
  "task": "Fix bug #123",
  "workStream": "sentry-triage",
  "onSuccess": [
    {"action": "notify", "params": {"message": "Bug #123 fixed, ready for review"}},
    {"action": "create_task", "params": {"title": "Review fix for #123", "priority": "high"}}
  ]
}
```

---

## Phase C: Notifications & Real-time (Visibility upgrade)

### C1. Event Bus
**Internal event system for state transitions:**
- Task state changes → fire event
- Session state changes → fire event
- Work stream progress updates → fire event
- Configurable listeners (dashboard SSE, webhook, log)

### C2. SSE/WebSocket for Dashboard
**Replace htmx polling with push:**
- SSE endpoint at `/api/events/stream`
- Dashboard subscribes on page load
- Events: task_updated, session_status_changed, work_stream_progress
- Fallback to htmx polling if SSE disconnects

### C3. Notification Channels
- **Dashboard toast** — real-time via SSE
- **Slack webhook** — configurable URL, post on critical events
- **System notification** — `node-notifier` for desktop alerts (optional)

---

## Phase D: Lifecycle & Automation (Solving P2, P4)

### D1. Session Lifecycle Tracking
**Track agent session lifecycle beyond active/idle/closed:**
- spawned → initializing → active → idle → completing → completed/failed
- Detect lifecycle events from JSONL patterns
- Track associated resources (worktrees, branches, PRs)
- Surface "stale" sessions (idle > threshold)

### D2. Session Summarization
**Generate summaries on session close:**
- Trigger on session state → completed/failed
- Send recent events to Gemini 2.5 Flash via OpenRouter
- Store in `summaries` table
- Expose via `get_session_summary` MCP tool
- Show on dashboard session detail page

### D3. Task-Session Association
**Link tasks to the agent sessions working on them:**
- When a task moves to `in_progress`, record which session is working on it
- When session completes, update task status
- Dashboard shows: task → session → agent → events

---

## Phase E: External Integration (Solving P5)

### E1. Webhook Ingestion (Phase 6 from original plan)
- `POST /webhooks/github` endpoint
- HMAC SHA-256 signature verification
- Event normalization (PR opened/merged/closed, issues, push)
- `webhook_events` table
- MCP tools: `query_webhook_events`, `get_pr_status`

### E2. PR Lifecycle Tracking
- Link PRs to tasks and work streams
- Track: opened → reviewed → approved → merged
- Auto-update task status on PR merge
- Dashboard shows PR state per task

---

## Phase F: Context Services (Solving P1, P6)

### F1. Context Compaction
**Summarize long sessions into retrievable summaries:**
- Periodic compaction: every N events, generate summary
- Store alongside raw events (lossless — raw data always available)
- `get_compacted_context` MCP tool returns summary + recent events
- Reduces token usage when agents need historical context

### F2. Context Expansion (Subagent Pattern)
**When an agent needs detail from a summarized region:**
- `expand_context` MCP tool takes session + time range
- Returns full raw events for that range
- Agent gets focused detail without loading entire history

### F3. JIT Context Assembly
**MCP tools that return focused slices, not entire histories:**
- `get_relevant_context` — given a query, return the most relevant events across sessions
- Combines semantic search + recency weighting + session affinity
- Returns just enough context for the agent's current task

---

## Sequencing

```
Phase A (wire what exists)     ← Start here, 1-2 days
  ↓
Phase B (work streams)         ← Core value add, 3-5 days
  ↓
Phase C (notifications)        ← Visibility, 2-3 days
  ↓
Phase D (lifecycle)            ← Automation, 3-5 days
  ↓
Phase E (external)             ← Integration, 3-5 days
  ↓
Phase F (context services)     ← Advanced, 5-7 days
```

Phases C and D can run in parallel. Phase E depends on B (work streams need to exist before PR tracking links to them). Phase F depends on A (embedding pipeline must be wired first).

---

## What This Enables

After all phases, a user can:

1. **Declare priorities** — "These 5 bugs are critical, these 10 are medium"
2. **Fire and forget** — each task has completion handlers defined upfront
3. **See everything** — dashboard shows all work streams, their tasks, associated sessions, PRs
4. **Get notified** — completion, failure, stale sessions, PR reviews needed
5. **Recover context** — semantic search across all sessions, expand any historical region
6. **Never lose track** — agent hierarchy, lifecycle tracking, task-session-PR association

The human's job reduces to: set priorities, review PRs, handle escalations. Everything else is automated.
