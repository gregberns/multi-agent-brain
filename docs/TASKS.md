# Multi-Agent Brain - Future Tasks

## Recently Completed

### Coordination Layer (v1)
- [x] Migration 003: tasks, task_updates, project_briefs tables
- [x] Task repository with optimistic concurrency
- [x] Project brief repository with upsert
- [x] 6 coordination MCP tools: create_task, list_tasks, update_task, get_task_board, get_project_brief, set_project_brief
- [x] REST API endpoints for tasks and briefs
- [x] Dashboard: kanban task board, brief viewer, task detail with activity timeline
- [x] 364 tests passing across 23 files

## High Priority

### Coordinator Agent Pattern
- [ ] Design a "coordinator" agent that reads the task board and allocates work
- [ ] Agent reads project briefs for context, creates subtasks from large tasks
- [ ] Periodic sweep: detect stale claimed tasks (agent crashed), re-open them
- [ ] Integration with Claude Code: agent reads task board on startup via MCP

### Task Dependencies
- [ ] Add task_dependencies junction table (proper relational model)
- [ ] Dependency-aware task listing (show blocked tasks)
- [ ] Cascade status checks (auto-unblock when dependencies complete)

### Webhook Ingestion (Phase 6)
- [ ] Install and configure ngrok for webhook tunneling
- [ ] Create GitHub webhook receiver endpoint at POST /webhooks/github
- [ ] Parse GitHub events: PR opened/merged/closed, issue updates, push events
- [ ] Create webhook_events migration (003-webhook-events.sql)
- [ ] Create webhook repository and storage
- [ ] Add MCP tools: query_webhook_events, get_pr_status
- [ ] Add dashboard page for webhook events
- [ ] Webhook signature verification (HMAC SHA-256)

### Wire Embedding Pipeline into Ingestion
- [ ] After events are ingested, queue them for embedding
- [ ] Background worker that processes embedding queue
- [ ] Register semantic_search MCP tool in the MCP server
- [ ] Add semantic search to the dashboard search page
- [ ] Configurable: skip embedding if no API key set

### Agent Relationship Tracking
- [ ] Detect parent/child agent relationships from JSONL paths
  - Parent sessions: `{project}/{session-id}.jsonl`
  - Sub-agents: `{project}/{session-id}/subagents/agent-{id}.jsonl`
- [ ] Add parent_session_id column to sessions table
- [ ] Show agent hierarchy in dashboard
- [ ] MCP tool: get_agent_tree (shows parent + children)

## Medium Priority

### Summarization Pipeline
- [ ] Use Gemini 2.5 Flash to generate session summaries
- [ ] Summarize on session close (system turn_duration event)
- [ ] Store summaries in a new table
- [ ] MCP tool: get_session_summary
- [ ] Dashboard: show summary on session detail page

### Real-time Dashboard Updates
- [ ] Replace htmx polling with WebSocket or SSE push
- [ ] Server publishes events as they're ingested
- [ ] Dashboard subscribes and updates live
- [ ] Show a live activity feed

### Token Usage Analytics
- [ ] Aggregate token usage per session, per project, per day
- [ ] Add analytics API endpoint
- [ ] Dashboard page with charts (use a simple charting lib)
- [ ] MCP tool: get_token_usage_summary

### Sentry Integration
- [ ] Sentry webhook receiver
- [ ] Auto-create issues/tasks from Sentry errors
- [ ] Link errors to agent sessions (by project path)
- [ ] MCP tool: get_sentry_errors

## Lower Priority

### Postgres Migration Path
- [ ] Create a Postgres-compatible Database adapter
- [ ] Use pgvector for native vector similarity search
- [ ] Docker compose file for Postgres + the app
- [ ] Migration from SQLite to Postgres (data export/import)

### Authentication
- [ ] Simple API key authentication for the REST API
- [ ] MCP authentication headers
- [ ] Dashboard: basic auth or token-based

### Multi-machine Support
- [ ] Support watching JSONL files from remote machines (rsync, NFS mount)
- [ ] Or: agents POST events to the brain's webhook endpoint
- [ ] Agent registration: each agent reports its own identity

### Notification System
- [ ] Notify when agents fail (error events)
- [ ] Notify on long-running sessions
- [ ] Slack webhook integration
- [ ] Desktop notifications

### Data Retention
- [ ] Configurable retention period for events
- [ ] Compress/archive old session data
- [ ] Prune embeddings for deleted events

### Extended MCP Resources
- [ ] Resource: project overview (all sessions for a project)
- [ ] Resource: token usage dashboard
- [ ] Resource: active conversations (what agents are currently discussing)
- [ ] Prompt: session-briefing (summarize what a session has been doing)

### CLI Tool
- [ ] `brain status` - show agent statuses from terminal
- [ ] `brain search <query>` - search events
- [ ] `brain sessions` - list sessions
- [ ] Talks to REST API
