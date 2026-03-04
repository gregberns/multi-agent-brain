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
import { taskRepository } from './db/repositories/tasks.js';
import { briefRepository } from './db/repositories/briefs.js';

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

  // ── Coordination API: Tasks ──────────────────────────────────────────────

  fastify.get('/api/tasks', async (request) => {
    const { status, priority, assigned_to, parent_task_id, tags } = request.query as {
      status?: string;
      priority?: string;
      assigned_to?: string;
      parent_task_id?: string;
      tags?: string;
    };
    const filter: {
      status?: string;
      priority?: string;
      assigned_to?: string;
      parent_task_id?: string;
      tags?: string[];
    } = {};
    if (status) filter.status = status;
    if (priority) filter.priority = priority;
    if (assigned_to) filter.assigned_to = assigned_to;
    if (parent_task_id) filter.parent_task_id = parent_task_id;
    if (tags) filter.tags = tags.split(',').map((t) => t.trim());
    return taskRepository.listTasks(db, filter);
  });

  fastify.post('/api/tasks', async (request, reply) => {
    const body = request.body as {
      id: string;
      title: string;
      description?: string;
      priority?: string;
      created_by?: string;
      parent_task_id?: string;
      tags?: string[];
      context?: string;
    };
    taskRepository.createTask(db, {
      id: body.id,
      title: body.title,
      description: body.description ?? null,
      status: 'open',
      priority: body.priority ?? 'medium',
      created_by: body.created_by ?? null,
      assigned_to: null,
      parent_task_id: body.parent_task_id ?? null,
      tags: body.tags ? JSON.stringify(body.tags) : null,
      context: body.context ?? null,
    });
    const task = taskRepository.getTask(db, body.id);
    reply.code(201);
    return task;
  });

  fastify.get('/api/tasks/board', async () => {
    return taskRepository.getTaskBoard(db);
  });

  fastify.get('/api/tasks/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const task = taskRepository.getTask(db, id);
    if (!task) {
      reply.code(404);
      return { error: 'Task not found' };
    }
    const updates = taskRepository.getTaskUpdates(db, id);
    return { ...task, updates };
  });

  fastify.patch('/api/tasks/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      expected_updated_at: string;
      title?: string;
      description?: string;
      status?: string;
      priority?: string;
      assigned_to?: string;
      context?: string;
      tags?: string[];
      session_id?: string;
    };
    const { expected_updated_at, session_id, tags, ...rest } = body;
    const updates: Record<string, unknown> = { ...rest };
    if (tags !== undefined) {
      updates.tags = JSON.stringify(tags);
    }
    const result = taskRepository.updateTask(db, id, updates, expected_updated_at);
    if (!result.updated) {
      reply.code(409);
      return { error: 'Conflict: task has been modified' };
    }
    return taskRepository.getTask(db, id);
  });

  // ── Coordination API: Briefs ─────────────────────────────────────────────

  fastify.get('/api/briefs', async () => {
    return briefRepository.listBriefs(db);
  });

  fastify.post('/api/briefs', async (request, reply) => {
    const body = request.body as {
      id: string;
      title: string;
      content: string;
      tags?: string[];
      created_by?: string;
    };
    briefRepository.setBrief(db, {
      id: body.id,
      title: body.title,
      content: body.content,
      tags: body.tags ? JSON.stringify(body.tags) : null,
      created_by: body.created_by ?? null,
    });
    const brief = briefRepository.getBrief(db, body.id);
    reply.code(201);
    return brief;
  });

  fastify.get('/api/briefs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const brief = briefRepository.getBrief(db, id);
    if (!brief) {
      reply.code(404);
      return { error: 'Brief not found' };
    }
    return brief;
  });

  fastify.delete('/api/briefs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = briefRepository.deleteBrief(db, id);
    if (!deleted) {
      reply.code(404);
      return { error: 'Brief not found' };
    }
    return { success: true };
  });

  return fastify;
}
