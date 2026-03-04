Add a new MCP tool to the Multi-Agent Brain server.

The tool should be added in `src/mcp/server.ts` inside the `createMcpServer()` function.

Follow the existing pattern:
1. Use `mcp.tool(name, description, zodSchema, handler)`
2. Query data through repository modules in `src/db/repositories/`
3. Return `{ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }`
4. Add corresponding tests in `tests/mcp/server.test.ts`
5. Run `npm test` to verify

Tool name: $ARGUMENTS
