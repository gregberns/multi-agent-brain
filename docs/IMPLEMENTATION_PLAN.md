# Multi-Agent Brain - Implementation Plan

## Vision
A centralized hub that ingests Claude Code agent session logs, derives agent state,
enables semantic search via embeddings, and exposes everything through an MCP server
over HTTP plus a simple dashboard.

---

## Software Principles

1. **Test-Driven Development** - Write tests before implementation. Minimum 80% coverage.
2. **Vertical Slices** - Each phase delivers working, testable functionality end-to-end.
3. **Dependency Injection** - All modules receive their dependencies; no hidden singletons.
4. **Parse, Don't Validate** - Use TypeScript's type system to make illegal states unrepresentable.
5. **Idempotent Operations** - Re-processing the same JSONL file produces the same result.
6. **Configuration as Code** - Environment-specific values via .env, validated at startup.
7. **Small, Focused Modules** - Each file has a single responsibility under 200 lines.

---

## Technology Stack

| Component | Choice | Rationale |
|-----------|--------|-----------|
| Language | TypeScript (Node.js 22) | MCP SDK is first-class TS; good ecosystem |
| Database | PostgreSQL 16 + pgvector | Local, persistent, vector search |
| Testing | Vitest | Fast, native TS, good DX |
| MCP SDK | @modelcontextprotocol/sdk | Official; Streamable HTTP transport |
| HTTP Server | Fastify | Fast, plugin ecosystem, schema validation |
| File Watching | chokidar | Battle-tested, handles macOS FSEvents |
| LLM | Gemini 2.5 Flash via OpenRouter | $0.30/M in; cheap summarization |
| Embeddings | gemini-embedding-001 via OpenRouter | $0.15/M in; top MTEB scores |
| Frontend | Simple HTML + htmx | No build step; server-rendered |
| Migrations | postgres-migrations (or raw SQL runner) | Simple, no ORM |

---

## Project Structure

```
multi-agent-brain/
├── src/
│   ├── config/            # Startup config validation
│   │   └── index.ts       # Zod schema, env loading
│   ├── db/
│   │   ├── connection.ts   # Pg pool management
│   │   ├── migrate.ts      # Migration runner
│   │   └── repositories/
│   │       ├── sessions.ts
│   │       ├── events.ts
│   │       ├── embeddings.ts
│   │       └── webhooks.ts
│   ├── ingestion/
│   │   ├── watcher.ts      # chokidar file watcher
│   │   ├── parser.ts       # JSONL line parser with discriminated unions
│   │   ├── processor.ts    # Orchestrates: parse → store → update status
│   │   └── status.ts       # Derives agent status from events
│   ├── embedding/
│   │   ├── client.ts       # OpenRouter embedding client
│   │   ├── pipeline.ts     # Batch embedding generation
│   │   └── chunker.ts      # Text chunking for long content
│   ├── mcp/
│   │   ├── server.ts       # MCP server setup (HTTP transport)
│   │   ├── tools/
│   │   │   ├── agent-status.ts   # Query current agent states
│   │   │   ├── search.ts         # Semantic search tool
│   │   │   ├── session-history.ts # Browse session logs
│   │   │   └── summary.ts        # LLM-powered summaries
│   │   └── resources/
│   │       └── status-board.ts    # MCP resource: agent status
│   ├── dashboard/
│   │   ├── routes.ts       # Fastify routes for dashboard API
│   │   └── static/         # HTML, CSS, JS assets
│   ├── webhooks/
│   │   ├── github.ts       # GitHub webhook handler
│   │   └── receiver.ts     # Generic webhook receiver
│   ├── shared/
│   │   ├── types.ts        # Shared TypeScript types
│   │   └── logger.ts       # Structured logging
│   └── index.ts            # Application entry point / composition root
├── migrations/
│   ├── 001-base-schema.sql
│   ├── 002-pgvector.sql
│   ├── 003-events-table.sql
│   └── 004-webhook-events.sql
├── tests/
│   ├── ingestion/
│   │   ├── parser.test.ts
│   │   ├── watcher.test.ts
│   │   └── processor.test.ts
│   ├── db/
│   │   └── repositories/
│   ├── embedding/
│   │   ├── pipeline.test.ts
│   │   └── chunker.test.ts
│   ├── mcp/
│   │   └── tools/
│   └── fixtures/
│       └── sample.jsonl     # Real JSONL samples for testing
├── docs/
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── .env.example
```

---

## Implementation Phases

### Phase 0: Project Foundation (no external deps)
**Goal**: Runnable project skeleton with config, testing, and build.

- [ ] Initialize npm project with TypeScript strict mode
- [ ] Configure Vitest
- [ ] Set up .env.example and config module (Zod validation)
- [ ] Create shared types
- [ ] Create logger utility
- [ ] Verify: `npm test` runs, `npm run build` compiles
- [ ] First commit

### Phase 1: Database Foundation
**Goal**: Postgres connected, schema deployed, repository layer tested.

- [ ] PostgreSQL connection pool module
- [ ] SQL migration files (sessions, events, agent_status, embeddings)
- [ ] Migration runner (simple: reads SQL files, executes in order)
- [ ] Repository: sessions (CRUD)
- [ ] Repository: events (insert, query by session/type/time range)
- [ ] Integration tests with real Postgres
- [ ] Seed script for development

### Phase 2: Claude Log Ingestion
**Goal**: File watcher reads JSONL, parses events, stores in DB, derives agent status.

- [ ] JSONL parser module with discriminated union types for each event type:
  - user message, assistant message, tool_use, tool_result, progress, file-history-snapshot
- [ ] File watcher: monitors ~/.claude/projects/**/*.jsonl
- [ ] Ingestion processor: coordinates parse → store → status update
- [ ] Agent status derivation:
  - Active (assistant messages within last 60s)
  - Idle (session exists, no recent activity)
  - Completed (session ended)
- [ ] File offset tracking (don't re-read entire files)
- [ ] Unit tests for parser (fixture-based)
- [ ] Integration tests for full pipeline
- [ ] Handle: new sessions appearing, existing sessions growing

### Phase 3: MCP Server (HTTP)
**Goal**: Working MCP server over Streamable HTTP with query tools.

- [ ] Fastify HTTP server setup
- [ ] MCP server with StreamableHTTP transport on /mcp endpoint
- [ ] Tool: `get_agent_status` - returns all agent states or filtered
- [ ] Tool: `get_session_events` - query events by session, type, time
- [ ] Tool: `list_sessions` - list all tracked sessions with metadata
- [ ] Tool: `search_events` - text search across event content
- [ ] Resource: `agent-status-board` - MCP resource showing current status
- [ ] Tests: tool invocation, response format

### Phase 4: Embedding Pipeline
**Goal**: Content embedded via OpenRouter, semantic search working.

- [ ] OpenRouter client module (OpenAI-compatible API)
- [ ] Text chunker (split long conversations into embeddable chunks)
- [ ] Embedding pipeline: process new content → generate embeddings → store
- [ ] Background job: batch process un-embedded content
- [ ] MCP Tool: `semantic_search` - vector similarity search
- [ ] Tool: `search_similar_sessions` - find sessions with similar content
- [ ] Tests: chunker unit tests, embedding pipeline integration

### Phase 5: Dashboard
**Goal**: Simple web UI showing agent status and session overview.

- [ ] Dashboard Fastify routes (serves HTML)
- [ ] HTML page: Agent Status Board
  - Cards for each agent: name, project, status, last activity, current task
  - Auto-refresh via htmx polling (every 5s)
- [ ] HTML page: Session Timeline
  - Session list with expandable event log
  - Filter by project, time range, status
- [ ] HTML page: Search
  - Text search with results
  - Semantic search toggle (Phase 4 dependency)
- [ ] Static asset serving
- [ ] Minimal CSS (system fonts, cards, status colors)

### Phase 6: Webhook Ingestion (Future)
**Goal**: GitHub webhooks flow into the event hub.

- [ ] ngrok tunnel setup helper script
- [ ] GitHub webhook receiver endpoint
- [ ] Event normalization (PR opened, issue changed, etc.)
- [ ] Storage in webhook_events table
- [ ] MCP tools for querying webhook events

---

## Database Schema (Core)

```sql
-- Sessions table
CREATE TABLE sessions (
  id            UUID PRIMARY KEY,
  session_id    TEXT UNIQUE NOT NULL,
  project_path  TEXT NOT NULL,
  cwd           TEXT,
  git_branch    TEXT,
  slug          TEXT,
  version       TEXT,
  started_at    TIMESTAMPTZ NOT NULL,
  last_event_at TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL DEFAULT 'idle',
  event_count   INTEGER NOT NULL DEFAULT 0,
  jsonl_path    TEXT NOT NULL,
  file_offset   BIGINT NOT NULL DEFAULT 0
);

-- Events table
CREATE TABLE events (
  id            BIGSERIAL PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES sessions(session_id),
  event_type    TEXT NOT NULL, -- user, assistant, tool_use, tool_result, progress
  uuid          TEXT UNIQUE,
  parent_uuid   TEXT,
  timestamp     TIMESTAMPTZ NOT NULL,
  model         TEXT,
  content_text  TEXT,
  tool_name     TEXT,
  token_usage   JSONB,
  raw           JSONB NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Embeddings table
CREATE TABLE embeddings (
  id            BIGSERIAL PRIMARY KEY,
  event_id      BIGINT REFERENCES events(id),
  session_id    TEXT REFERENCES sessions(session_id),
  chunk_index   INTEGER NOT NULL DEFAULT 0,
  content_hash  TEXT NOT NULL,
  embedding     vector(3072), -- gemini-embedding-001 dimension
  content_text  TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Agent status (materialized view pattern)
CREATE TABLE agent_status (
  session_id    TEXT PRIMARY KEY REFERENCES sessions(session_id),
  project_path  TEXT NOT NULL,
  status        TEXT NOT NULL, -- active, idle, completed
  last_activity TIMESTAMPTZ NOT NULL,
  current_task  TEXT,
  model         TEXT,
  slug          TEXT,
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_events_session ON events(session_id);
CREATE INDEX idx_events_type ON events(event_type);
CREATE INDEX idx_events_timestamp ON events(timestamp);
CREATE INDEX idx_agent_status_status ON agent_status(status);
CREATE INDEX idx_sessions_status ON sessions(status);
CREATE INDEX idx_sessions_project ON sessions(project_path);
```

---

## Configuration (.env)

```
# Database
DATABASE_URL=postgresql://localhost:5432/agent_brain

# OpenRouter
OPENROUTER_API_KEY=
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_EMBED_MODEL=google/gemini-embedding-001
OPENROUTER_LLM_MODEL=google/gemini-2.5-flash

# Claude
CLAUDE_DIR=~/.claude

# Server
PORT=3000
MCP_PORT=3001
DASHBOARD_PORT=3002

# Webhook (future)
NGROK_AUTHTOKEN=
```

---

## Key Decisions Log

1. **TypeScript over Python/Go**: MCP SDK is first-class; single runtime for watcher + server + MCP.
2. **Fastify over Express**: Schema validation, speed, plugin system.
3. **pgvector over separate vector DB**: Same Postgres instance; no new infrastructure.
4. **htmx over React**: No build step; server-rendered; appropriate complexity for a dashboard.
5. **chokidar over fs.watch**: Handles macOS FSEvents quirks, recursive watching, debouncing.
6. **Single port architecture**: Fastify hosts MCP + dashboard + webhooks on same server, different route prefixes.
7. **Idempotent file processing**: Track file offsets to avoid re-processing; but parser is pure so re-processing is safe.
