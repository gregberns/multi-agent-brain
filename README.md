# Multi-Agent Brain

Centralized monitoring hub for Claude Code agent sessions. It watches `~/.claude/projects/` for JSONL session logs in real-time, parses events, tracks agent status (active/idle/closed), and makes everything queryable via MCP, REST API, and a live dashboard.

- Real-time file watching of Claude Code session logs
- Agent status tracking (active / idle / closed)
- SQLite storage with a repository abstraction (swappable to Postgres)
- MCP server over Streamable HTTP transport -- agents can query each other's state
- REST API for programmatic access
- Dark-themed dashboard with htmx auto-refresh
- Optional embedding pipeline (OpenRouter + Gemini) for semantic search

## Tech Stack

TypeScript, Node.js 22, Fastify, better-sqlite3, chokidar, htmx, MCP SDK (Streamable HTTP), Zod, Pino, Vitest (364 tests).

## Quick Start

```bash
git clone <repo>
cd multi-agent-brain
cp .env.example .env
npm install
npm run dev
```

That's it. SQLite is zero-config. The app creates `data/agent-brain.db` on first run.

**Prerequisites:** Node.js 22+, npm.

## URLs (default port 4100)

| URL | Purpose |
|-----|---------|
| http://localhost:4100/ | Dashboard |
| http://localhost:4100/mcp | MCP endpoint |
| http://localhost:4100/api/ | REST API |
| http://localhost:4100/health | Health check |

## REST API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/agents` | All agent statuses |
| GET | `/api/sessions` | Sessions (query: `?status=`, `?projectPath=`) |
| GET | `/api/sessions/:id/events` | Events for a session (query: `?eventType=`, `?limit=`, `?offset=`) |
| GET | `/api/events/recent` | Recent events (query: `?limit=`) |
| GET | `/api/events/search?q=text` | Text search across events |
| GET | `/api/tasks` | List tasks (query: `?status=`, `?priority=`, `?assigned_to=`, `?tags=`) |
| POST | `/api/tasks` | Create a task |
| GET | `/api/tasks/board` | Task board summary (counts by status/priority) |
| GET | `/api/tasks/:id` | Task detail with update history |
| PATCH | `/api/tasks/:id` | Update task (optimistic concurrency via `expected_updated_at`) |
| GET | `/api/briefs` | List project briefs |
| POST | `/api/briefs` | Create/update a project brief |
| GET | `/api/briefs/:id` | Get a project brief |
| DELETE | `/api/briefs/:id` | Delete a project brief |

## MCP Tools

| Tool | Description |
|------|-------------|
| `get_agent_status` | Current status of all agents |
| `list_sessions` | All tracked sessions |
| `get_session_events` | Events from a specific session |
| `search_events` | Text search across events |
| `get_recent_activity` | Most recent events |
| `create_task` | Create a task on the coordination board |
| `list_tasks` | List tasks with filters |
| `update_task` | Update/claim/complete a task (optimistic concurrency) |
| `get_task_board` | Task board summary |
| `get_project_brief` | Get a brief by ID or list all |
| `set_project_brief` | Create/update a project brief |

### MCP Resource

| URI | Description |
|-----|-------------|
| `brain://status-board` | Formatted agent status overview |

## Environment Variables

Copy `.env.example` to `.env`. All variables have sensible defaults except `OPENROUTER_API_KEY` (optional).

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `sqlite:./data/agent-brain.db` | Database connection. Use `postgresql://...` for Postgres. |
| `OPENROUTER_API_KEY` | _(empty)_ | Optional. Get one at https://openrouter.ai/keys -- only needed for semantic search / embeddings. |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | OpenRouter API base URL. Default works fine. |
| `OPENROUTER_EMBED_MODEL` | `google/gemini-embedding-001` | Embedding model for semantic search. |
| `OPENROUTER_LLM_MODEL` | `google/gemini-2.5-flash` | LLM model used by the embedding pipeline. |
| `CLAUDE_DIR` | `~/.claude` | Where Claude Code stores its data. |
| `PORT` | `4100` | Server port. |

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Development with hot reload (tsx watch) |
| `npm run build` | Compile TypeScript + copy static assets |
| `npm start` | Run compiled output |
| `npm test` | Run all tests (364 tests, ~15s) |
| `npm run test:coverage` | Tests with coverage report |
| `npm run migrate` | Run DB migrations manually |

## Setting Up MCP in Claude Code

To let Claude Code agents query the brain, add this to your MCP config.

**Global** (`~/.claude/settings.json`):

```json
{
  "mcpServers": {
    "agent-brain": {
      "type": "url",
      "url": "http://localhost:4100/mcp"
    }
  }
}
```

**Per-project** (`.mcp.json` in project root):

```json
{
  "mcpServers": {
    "agent-brain": {
      "type": "url",
      "url": "http://localhost:4100/mcp"
    }
  }
}
```

Once configured, agents can call tools like `get_agent_status`, `search_events`, `create_task`, `get_project_brief`, etc. to coordinate with each other.

## Project Structure

```
src/
├── config/          # Zod-validated env config
├── db/              # SQLite connection, migrations, repositories
├── ingestion/       # File watcher, JSONL parser, processor, status tracker
├── embedding/       # OpenRouter client, chunker, pipeline, similarity search
├── mcp/             # MCP server + Streamable HTTP routes
├── dashboard/       # HTML routes + htmx partials + static CSS
├── server.ts        # Fastify server composition
├── shared/          # Types, logger
└── index.ts         # Entry point
```

## Development Notes

- The file watcher monitors all projects under `~/.claude/projects/`, including sub-agent sessions.
- Dashboard auto-refreshes agent cards every 5s and sessions every 10s.
- The repository layer abstracts storage -- swap SQLite for Postgres by changing `DATABASE_URL`.
- Semantic search is entirely optional. Without `OPENROUTER_API_KEY`, everything else works fine.
