# Agent Development Guide

## Before You Start
1. Read CLAUDE.md for architecture overview
2. Run `npm test` to verify the codebase is healthy
3. Check `docs/IMPLEMENTATION_PLAN.md` for the full project plan and current status

## Adding a New Feature

### Adding a new MCP tool
1. Add the tool definition in `src/mcp/server.ts` inside `createMcpServer()`
2. Use Zod schemas for input validation (the MCP SDK handles this)
3. Query data through repository modules (never raw SQL in tool handlers)
4. Return `{ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }`
5. Add tests in `tests/mcp/server.test.ts`

### Adding a new REST API endpoint
1. Add the route in `src/server.ts`
2. Use typed Fastify generics for params/query
3. Add tests using `fastify.inject()` in `tests/server.test.ts`

### Adding a new dashboard page
1. Add the full-page route in `src/dashboard/routes.ts`
2. Add a corresponding partial route for htmx refresh
3. Use the `layout()` wrapper for full pages
4. Always escape user content with `escapeHtml()` to prevent XSS
5. Add tests in `tests/dashboard/routes.test.ts`

### Adding a new database table
1. Create a new migration file: `migrations/003-your-table.sql`
2. Create a repository in `src/db/repositories/your-table.ts`
3. Define an interface + implementation (same pattern as sessions.ts)
4. All methods take `Database` as first parameter
5. Add tests with in-memory SQLite

### Adding a new ingestion event type
1. Update types in `src/shared/types.ts` if needed
2. Handle the new type in `src/ingestion/parser.ts` extractContentText()
3. Add fixture data to `tests/fixtures/sample-events.jsonl`
4. Add parser tests

## Code Quality Checklist
- [ ] TypeScript compiles: `npm run build`
- [ ] All tests pass: `npm test`
- [ ] New code has tests
- [ ] No `any` types without justification
- [ ] Repositories use dependency injection (Database as first param)
- [ ] HTML output escapes user content
- [ ] New features documented in CLAUDE.md if architectural

## Debugging Tips
- Set `LOG_LEVEL=debug` for verbose output
- SQLite database is at `data/agent-brain.db` (or whatever DATABASE_URL says)
- Use `sqlite3 data/agent-brain.db` to inspect data directly
- The watcher processes ALL .jsonl files under ~/.claude/projects/ recursively
- Sub-agent sessions are in `{session-id}/subagents/agent-{id}.jsonl`

## Current Limitations
- Embedding pipeline requires OPENROUTER_API_KEY to be set
- Vector search is brute-force cosine similarity in JS (fine for local scale)
- No webhook ingestion yet (Phase 6)
- No authentication on the server
- Dashboard doesn't show sub-agent relationships (parent/child sessions)
