import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Database } from '../db/connection.js';
import { createMcpServer } from './server.js';

export interface McpRoutesOptions {
  db: Database;
}

/**
 * Fastify plugin that mounts the MCP Streamable HTTP transport.
 *
 * Registers POST, GET, and DELETE handlers at the plugin prefix (e.g. /mcp)
 * so that MCP clients can communicate over Streamable HTTP.
 */
export async function mcpRoutes(
  fastify: FastifyInstance,
  opts: McpRoutesOptions,
): Promise<void> {
  const { db } = opts;

  // Map of session ID -> transport for stateful sessions
  const transports = new Map<string, StreamableHTTPServerTransport>();

  /**
   * POST / — handles JSON-RPC requests from MCP clients.
   * Each initialization creates a new transport + MCP server pair.
   * Subsequent requests reuse the transport for the given session.
   */
  fastify.post('/', {
    config: {
      rawBody: true,
    },
    handler: async (request, reply) => {
      // Determine the session ID from the request header
      const sessionId = request.headers['mcp-session-id'] as string | undefined;

      let transport: StreamableHTTPServerTransport;

      if (sessionId && transports.has(sessionId)) {
        // Reuse existing transport
        transport = transports.get(sessionId)!;
      } else if (!sessionId) {
        // New session — create transport and MCP server
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
        });

        const mcp = createMcpServer(db);
        await mcp.connect(transport);

        // After connecting, the transport has a session ID
        if (transport.sessionId) {
          transports.set(transport.sessionId, transport);

          // Clean up on close
          transport.onclose = () => {
            if (transport.sessionId) {
              transports.delete(transport.sessionId);
            }
          };
        }
      } else {
        // Invalid session ID
        reply.status(404).send({ error: 'Session not found' });
        return;
      }

      // Let the transport handle the request via raw Node.js objects.
      // We must hijack the reply so Fastify does not try to send its own response.
      await reply.hijack();
      await transport.handleRequest(request.raw, reply.raw, request.body);
    },
  });

  /**
   * GET / — opens an SSE stream for server-initiated messages.
   */
  fastify.get('/', async (request, reply) => {
    const sessionId = request.headers['mcp-session-id'] as string | undefined;

    if (!sessionId || !transports.has(sessionId)) {
      reply.status(400).send({ error: 'Missing or invalid session ID' });
      return;
    }

    const transport = transports.get(sessionId)!;
    await reply.hijack();
    await transport.handleRequest(request.raw, reply.raw);
  });

  /**
   * DELETE / — closes the MCP session and cleans up resources.
   */
  fastify.delete('/', async (request, reply) => {
    const sessionId = request.headers['mcp-session-id'] as string | undefined;

    if (!sessionId || !transports.has(sessionId)) {
      reply.status(404).send({ error: 'Session not found' });
      return;
    }

    const transport = transports.get(sessionId)!;
    await reply.hijack();
    await transport.handleRequest(request.raw, reply.raw);
  });
}
