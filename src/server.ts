import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Database } from './db/connection.js';
import { mcpRoutes } from './mcp/routes.js';
import { dashboardRoutes } from './dashboard/routes.js';
import { agentStatusRepository } from './db/repositories/agent-status.js';
import { sessionRepository } from './db/repositories/sessions.js';
import { eventRepository } from './db/repositories/events.js';

/**
 * Create and configure the main Fastify server.
 *
 * Registers:
 * - CORS
 * - MCP Streamable HTTP transport at /mcp
 * - REST API endpoints under /api
 * - Health check at /health
 */
export async function createServer(db: Database, opts?: { logger?: boolean }) {
  const fastify = Fastify({ logger: opts?.logger ?? true });

  await fastify.register(cors);

  // Static files for the dashboard
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  await fastify.register(fastifyStatic, {
    root: path.join(__dirname, 'dashboard', 'static'),
    prefix: '/static/',
  });

  // Dashboard HTML pages
  await fastify.register(dashboardRoutes, { db });

  // MCP Streamable HTTP transport
  await fastify.register(mcpRoutes, { db, prefix: '/mcp' });

  // ── Health check ─────────────────────────────────────────────────────────

  fastify.get('/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  // ── REST API routes ──────────────────────────────────────────────────────

  fastify.get('/api/agents', async () => {
    return agentStatusRepository.listAgentStatuses(db);
  });

  fastify.get('/api/sessions', async (request) => {
    const { status, projectPath } = request.query as {
      status?: string;
      projectPath?: string;
    };
    return sessionRepository.listSessions(db, { status, projectPath });
  });

  fastify.get<{
    Params: { sessionId: string };
    Querystring: { eventType?: string; limit?: string; offset?: string };
  }>('/api/sessions/:sessionId/events', async (request) => {
    const { sessionId } = request.params;
    const { eventType, limit, offset } = request.query;
    return eventRepository.getEventsBySession(db, sessionId, {
      eventType,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  });

  fastify.get('/api/events/recent', async (request) => {
    const { limit } = request.query as { limit?: string };
    return eventRepository.getRecentEvents(db, limit ? Number(limit) : 20);
  });

  fastify.get('/api/events/search', async (request) => {
    const { q } = request.query as { q?: string };
    if (!q) return [];
    return eventRepository.searchEvents(db, q);
  });

  return fastify;
}
