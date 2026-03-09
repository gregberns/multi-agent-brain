# Gap Analysis: Spec vs Implementation

What was planned (in IMPLEMENTATION_PLAN.md and TASKS.md) versus what actually got built.

## Fully Implemented

### Phase 0: Foundation
- TypeScript strict mode, ESM, Vitest (364 tests / 23 files)
- Zod-validated config, logger utility

### Phase 1: Database
- SQLite + better-sqlite3, WAL mode, repository pattern
- Three migrations: base schema, embeddings, coordination

### Phase 2: Ingestion
- Chokidar watcher on `~/.claude/projects/`
- JSONL parser with discriminated union types
- Agent status derivation (active/idle/closed)
- File offset tracking for incremental processing
- Handles main sessions + sub-agent sessions

### Phase 3: MCP Server
- Fastify on port 4100, Streamable HTTP at `/mcp`
- 11 MCP tools: `get_agent_status`, `list_sessions`, `get_session_events`, `search_events`, `get_recent_activity`, `create_task`, `list_tasks`, `update_task`, `get_task_board`, `get_project_brief`, `set_project_brief`
- 1 MCP resource: `brain://status-board`

### Phase 5: Dashboard (Partial)
- 5 pages: Status Board, Sessions, Tasks (kanban), Briefs, Search
- htmx auto-refresh, server-rendered HTML, XSS prevention

### Coordination Layer
- Task board (open → in_progress → done → cancelled)
- Priority levels, parent-child tasks, project briefs
- Optimistic concurrency, append-only update log
- REST API endpoints

---

## Half-Built (Infrastructure Exists, Not Wired)

### Embedding Pipeline (Phase 4) — 50%
**What exists:**
- `src/embedding/client.ts` — OpenRouter API integration
- `src/embedding/pipeline.ts` — Pipeline with content-hash deduplication
- `src/embedding/repository.ts` — Vector storage in SQLite BLOBs
- `src/embedding/search.ts` — Cosine similarity search
- `src/embedding/chunker.ts` — Configurable text chunker
- 5 test files, 38 tests passing

**What's missing:**
- [ ] Events never queued for embedding during ingestion
- [ ] No background worker to process embedding queue
- [ ] `semantic_search` MCP tool never registered in `src/mcp/server.ts`
- [ ] Dashboard search page hardcoded to text search only
- [ ] Requires `OPENROUTER_API_KEY` — no fallback or docs for setup

### Task Dependencies — 20%
- `parent_task_id` exists for subtasks
- No `task_dependencies` junction table
- No blocked/unblocked cascading
- No dependency-aware task listing

---

## Fully Missing (0%)

### Phase 6: Webhook Ingestion
- No GitHub webhook receiver endpoint
- No event normalization (PR opened/merged, issues, push)
- No `webhook_events` table or migration
- No MCP tools: `query_webhook_events`, `get_pr_status`
- No webhook signature verification (HMAC SHA-256)
- No ngrok tunnel helpers
- **Impact:** Agents can't react to PR/issue lifecycle events

### Agent Relationship Tracking
- No `parent_session_id` column in sessions table
- No parent/child hierarchy detection from file paths
- No `get_agent_tree` MCP tool
- No dashboard hierarchy visualization
- **Note:** Sub-agents ARE discovered (7 main + 23 sub-agents found in practice) but shown flat

### Session Summarization
- No LLM summary generation on session close
- No `summaries` table
- No `get_session_summary` MCP tool
- No trigger logic (e.g., on `turn_duration` system event)

### Real-time Dashboard
- No WebSocket or SSE support
- htmx polling only (fixed intervals)
- No live activity feed

### Token Usage Analytics
- Data exists in DB (`token_input`, `token_output` in agent_status)
- No aggregation queries
- No analytics endpoint or dashboard page
- No `get_token_usage_summary` MCP tool

### Notification System
- No Slack webhook integration
- No desktop notifications
- No event-driven alerts on task state changes

### Authentication
- No API key auth
- No MCP auth headers
- Open access assumed (local use only)

### CLI Tool
- No `brain status`, `brain search`, `brain sessions` commands

### Coordinator Agent Pattern
- No documentation for coordinator pattern
- No integration guide for Claude Code agents
- No stale task detection
- No task allocation heuristics

### Data Retention
- No archival or pruning policies
- No configurable TTL on old sessions/events

### Postgres Migration Path
- Repository pattern is swappable (by design)
- No actual Postgres adapter or migration scripts

### Extended MCP Resources
- Only 1 resource implemented (`brain://status-board`)
- Plan called for session-specific resources, analytics resources

---

## Database Schema Gaps

**Migration 001 (`sessions` table):**
- Missing `parent_session_id` column (blocks agent hierarchy)

**Migration 003 (`tasks` table):**
- Missing `task_dependencies` junction table
- Missing `webhook_events` table (Phase 6)

**Not created:**
- `summaries` table
- `webhook_events` table
- `task_dependencies` table

---

## Problem Mapping

From sidegig-mcp's PROBLEMS.md — 9 problems this project should solve:

| Problem | Description | Current Coverage |
|---------|-------------|-----------------|
| P1: Context Hostage | Sessions hold context that'd be lost if closed | Logs ingested but not semantically queryable |
| P2: Lifecycle Amnesia | Agents forget cleanup steps (PR, worktree, rebase) | No lifecycle tracking or completion handlers |
| P3: Post-Pipeline Review | Output isn't production-ready after agent run | No review integration |
| P4: Fire-and-Forget | Can't hand off spec to autonomous execution | Basic task board, no job execution |
| P5: Parallel PR Overhead | N PRs = exponential management burden | No PR tracking, no webhook ingestion |
| P6: Write-Only Logs | Captured but can't be queried meaningfully | Text search only; semantic search built but not wired |
| P7: Tool Lock-In | All tuning is Claude Code-specific | MCP is tool-agnostic (partial mitigation) |
| P8: Agate/Leash Opacity | Can't evaluate how external tools compose | No integration layer |
| P9: Linear vs Iterative | Pipeline doesn't include feedback loops | No iterative loop support |
