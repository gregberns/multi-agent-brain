# Architecture Vision: From Log Viewer to Coordination Hub

## Current State

Multi-agent-brain is a log viewer with a task board bolted on:

```
JSONL files → watcher → parser → SQLite → dashboard/MCP tools
```

It ingests Claude Code session logs, stores events, and provides a dashboard + MCP interface for querying them. The coordination layer (tasks, briefs) was added recently but operates independently of the ingestion pipeline.

## Target State

An agent coordination hub that manages priorities, tracks lifecycle, automates post-completion actions, and provides semantic context recovery:

```
                    ┌─────────────────────────────┐
                    │   PRIORITY / WORK STREAMS    │
                    │  (user declares priorities)   │
                    └──────────┬──────────────────┘
                               │
                    ┌──────────▼──────────────────┐
                    │    EVENT COORDINATOR         │
                    │  • Completion handlers       │
                    │  • Lane queue (serial/lane)  │
                    │  • Priority drain (hi→lo)    │
                    │  • Lifecycle automation       │
                    └──────────┬──────────────────┘
                               │
          ┌────────────────────┼────────────────────┐
          │                    │                     │
┌─────────▼────────┐ ┌────────▼─────────┐ ┌────────▼─────────┐
│  LOG PROCESSING   │ │  JOB EXECUTION   │ │  NOTIFICATION    │
│  • JSONL ingest   │ │  • Spawn agents  │ │  • Task complete │
│  • Semantic index │ │  • Timeout mgmt  │ │  • Review needed │
│  • State extract  │ │  • Worktree mgmt │ │  • Failure alert │
│  • Compaction     │ │  • Completion CB │ │  • Priority shift │
└──────────────────┘ └──────────────────┘ └──────────────────┘
```

---

## Three-Layer Architecture

### Layer 1: Log Processing Pipeline (exists, needs wiring)

**What it does:** Watches JSONL session logs, extracts structured information, indexes for retrieval.

**Current:** Ingests raw events into SQLite. Text search via MCP tool.

**Target additions:**
- Semantic indexing via embedding pipeline (infrastructure exists, needs wiring)
- Incremental state extraction: tasks discovered, decisions made, state changes
- Session summarization on close (via Gemini 2.5 Flash)
- Agent hierarchy detection from file paths
- Context compaction summaries for long sessions

### Layer 2: Event Coordinator (new)

**What it does:** Receives events (task completed, session closed, PR merged, priority changed) and executes predefined responses.

**Key concept — "Define response at creation time":**
Instead of the human remembering what to do when an agent finishes, the response is declared upfront:

```typescript
// When creating a job, define what happens next
createJob({
  title: "Fix bug #123",
  workStream: "sentry-triage",
  priority: "high",
  onSuccess: [
    { action: "run_review", branch: "fix/bug-123" },
    { action: "create_pr", ifReviewPasses: true },
    { action: "notify", channel: "dashboard" }
  ],
  onFailure: [
    { action: "log_failure" },
    { action: "notify", summary: true }
  ]
})
```

**Components:**
- **Work streams** — group related tasks under a named priority
- **Lane queue** — each session gets a serial execution lane; tasks within a lane run one at a time
- **Priority drain** — process high-priority lanes before low-priority
- **Completion handlers** — predefined success/failure actions
- **Lifecycle tracker** — spawned → active → idle → completed/failed

### Layer 3: Notification & Visibility (new)

**What it does:** Fires alerts on state transitions. Keeps humans informed without requiring them to poll.

**Channels:**
- Dashboard (real-time via SSE/WebSocket)
- Slack webhooks
- Desktop notifications (optional)
- MCP notifications to connected clients

**Triggers:**
- Task state change (especially: completed, failed, blocked)
- Agent session close
- PR state change (needs webhook ingestion)
- Priority escalation
- Long-running task timeout

---

## Key New Concepts

### Work Streams

A work stream groups related tasks under a named priority. It tracks aggregate progress and lets the coordinator manage them as a unit.

```typescript
interface WorkStream {
  id: string;
  name: string;                    // "sentry-bug-triage"
  priority: "critical" | "high" | "medium" | "low";
  jobs: Job[];
  status: WorkStreamStatus;        // computed: "3/5 done, 1 failed, 1 in progress"
  createdAt: string;
  completionHandler?: Handler[];   // fires when ALL jobs done
}
```

**User interaction:** "I want to fix these 5 Sentry bugs. Priority: high. When each is done, run review and create PR."

The coordinator creates a work stream, spawns jobs, and manages the lifecycle. The user reviews PRs — nothing else.

### Completion Handlers

Every job defines its next steps at creation time. No reliance on agent memory or human recall.

```typescript
interface CompletionHandler {
  action: string;           // "run_review" | "create_pr" | "notify" | "spawn_job" | "cleanup"
  condition?: string;       // "review_passes" | "always"
  params?: Record<string, unknown>;
}
```

**Why this matters:** Problem P2 (Lifecycle Amnesia) exists because agents forget post-completion steps. With completion handlers, the system remembers — the agent just needs to finish its work.

### Lane Queue

Borrowed from OpenClaw. Each session/agent gets its own lane. Tasks within a lane execute serially. Lanes can run in parallel (up to a concurrency cap).

```
Lane: session-abc     Lane: session-def     Lane: session-ghi
  ├─ task-1 (done)      ├─ task-4 (active)    ├─ task-7 (active)
  ├─ task-2 (active)    └─ task-5 (queued)    └─ task-8 (queued)
  └─ task-3 (queued)
```

**Benefits:**
- Prevents coordination conflicts (two agents editing same file)
- Prevents upstream rate limit hits
- Enables priority-based scheduling across lanes

### Context Recovery

The embedding pipeline (already built) enables context recovery — agents can query historical sessions semantically instead of re-reading entire JSONL files.

**MCP tools to add:**
- `semantic_search` — find relevant events across all sessions
- `expand_context` — given a session + time range, return full detail
- `get_session_summary` — condensed summary of a session

This solves P1 (Context Hostage): you can close a session because multi-agent-brain has indexed and can recover the context.

---

## How This Relates to OpenClaw

OpenClaw's architecture provides the reference model for several components:

| OpenClaw Concept | Multi-Agent Brain Equivalent |
|-----------------|------------------------------|
| Gateway / Session Coordinator | Event Coordinator |
| Lane Queue (serial per session) | Lane Queue (same concept) |
| Context Window Guard + Compaction | Context Recovery service |
| Subagent Expansion | `expand_context` MCP tool |
| JSONL Transcript Persistence | Already implemented (ingestion) |
| Lifecycle Hooks | Completion Handlers |
| Cron-triggered evaluation | Work stream progress checks |
| System Prompt Builder | Project Briefs (existing) |

**Key difference:** OpenClaw runs its own agentic loop (intake → inference → tools → persist). Multi-agent-brain doesn't run agents directly — it observes and coordinates external agent sessions (Claude Code, Kilroy, etc). This is a feature, not a limitation: it means we're tool-agnostic.

---

## End-to-End Flow

```
1. Human declares priority
   "Fix these 5 Sentry bugs. High priority."

2. Coordinator creates work stream
   work_stream: "sentry-triage", priority: high
   jobs: [bug-1, bug-2, bug-3, bug-4, bug-5]
   each with: onSuccess → review → PR → notify

3. Jobs execute (in lanes, priority-ordered)
   Lane 1: bug-1 (Claude Code session started)
   Lane 2: bug-2 (Claude Code session started)
   Lane 3: idle (concurrency cap = 2)

4. Log processor watches sessions
   Extracts: files changed, tests run, decisions made
   Updates job status in real-time
   Indexes events for semantic search

5. Job completes → completion handler fires
   bug-1 succeeds → run review → review passes → create PR → notify

6. Human reviews PRs
   Dashboard shows: "sentry-triage: 3/5 done, 2 in progress"
   Only action needed: approve/reject PRs
```

---

## What We're NOT Building

- **Our own LLM inference loop** — we coordinate external agents, not run our own
- **A Kilroy/Ruflo replacement** — those are pipeline execution engines; we're the coordination layer above them
- **A full CI/CD system** — we trigger and observe, not execute builds
- **A general-purpose task manager** — focused specifically on agent session coordination
