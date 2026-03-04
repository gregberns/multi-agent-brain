# Multi-Agent Brain

## Project Overview
Centralized monitoring hub for Claude Code agent sessions. Watches JSONL logs, tracks agent state, exposes MCP + REST API + dashboard.

## Architecture
- **Entry point**: `src/index.ts` - composition root wiring DB → ingestion → server
- **Database**: SQLite (better-sqlite3) with WAL mode. Repository pattern for swappable backends.
- **Ingestion**: `src/ingestion/` - chokidar watcher → JSONL parser → processor → DB
- **Coordination**: `src/db/repositories/tasks.ts` + `briefs.ts` - Task board + project briefs for multi-agent coordination
- **MCP Server**: `src/mcp/` - Streamable HTTP transport at /mcp with 11 tools + 1 resource
- **Dashboard**: `src/dashboard/` - server-rendered HTML + htmx, no build step
- **Embedding**: `src/embedding/` - OpenRouter + Gemini, cosine similarity in JS
- **Server**: `src/server.ts` - Fastify with CORS, static files, MCP routes, REST API, dashboard

## Development Rules
- **TypeScript strict mode** - no `any` types without justification
- **ESM modules** - all imports use `.js` extension
- **Test-driven** - write tests in `tests/` mirroring `src/` structure. Use Vitest.
- **Repository pattern** - all DB access through repository objects that take `Database` as first param
- **Pure functions** - parsers and utility modules must be side-effect-free
- **SQLite for tests** - use `:memory:` databases, run migrations in each test setup
- **No ORM** - raw SQL in repository modules
- **Dependency injection** - no hidden singletons; pass dependencies explicitly

## Key Conventions
- Default port: 4100
- Dates stored as ISO strings in SQLite
- Config validated with Zod at startup
- JSONL events use discriminated union types
- Dashboard uses htmx for auto-refresh, no frontend build step
- Static CSS at `src/dashboard/static/style.css` (copied to dist/ during build)
- Build script: `tsc && cp -r src/dashboard/static dist/dashboard/static`

## Common Commands
- `npm run dev` - development with hot reload
- `npm test` - run all tests
- `npm run build` - compile TypeScript + copy static assets
- `npm run migrate` - run database migrations

## File Layout
- `src/config/` - Zod config schema, env loading
- `src/db/connection.ts` - SQLite wrapper
- `src/db/migrate.ts` - migration runner
- `src/db/repositories/` - sessions, events, agent-status, embeddings, tasks, briefs
- `src/ingestion/parser.ts` - JSONL parser (pure, no side effects)
- `src/ingestion/watcher.ts` - chokidar file watcher
- `src/ingestion/processor.ts` - glue: watcher + parser + DB
- `src/ingestion/status.ts` - in-memory agent status tracker
- `src/embedding/` - client, chunker, pipeline, repository, search
- `src/mcp/server.ts` - MCP tool/resource definitions
- `src/mcp/routes.ts` - Streamable HTTP transport plugin
- `src/dashboard/routes.ts` - HTML routes + htmx partials
- `migrations/` - SQL migration files (numbered)
- `tests/` - mirrors src/ structure

## Testing
- 364 tests across 23 files
- Use `vitest run` or `npm test`
- Database tests use in-memory SQLite
- Embedding tests mock the HTTP client (no real API calls)
- Watcher tests use real temp directories

## Claude JSONL Event Types
The parser handles: user, assistant, progress, file-history-snapshot, queue-operation, system, pr-link.
Tool results are embedded in assistant message content blocks (no separate type).
