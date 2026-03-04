import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createServer } from '../../src/server.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

describe('Coordination API', () => {
  let db: Database;
  let server: FastifyInstance;

  beforeEach(async () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
    server = await createServer(db, { logger: false });
  });

  afterEach(async () => {
    await server.close();
    db.close();
  });

  // ── Task Endpoints ──────────────────────────────────────────────────────

  describe('GET /api/tasks', () => {
    it('should return empty array when no tasks exist', async () => {
      const response = await server.inject({ method: 'GET', url: '/api/tasks' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });

    it('should return all tasks', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1' },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't2', title: 'Task 2' },
      });

      const response = await server.inject({ method: 'GET', url: '/api/tasks' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });

    it('should filter tasks by status', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks?status=open',
      });
      expect(response.statusCode).toBe(200);
      const tasks = response.json();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].status).toBe('open');
    });

    it('should filter tasks by priority', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1', priority: 'high' },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't2', title: 'Task 2', priority: 'low' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks?priority=high',
      });
      expect(response.statusCode).toBe(200);
      const tasks = response.json();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].priority).toBe('high');
    });

    it('should filter tasks by assigned_to', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks?assigned_to=agent-1',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(0);
    });

    it('should filter tasks by parent_task_id', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 'parent', title: 'Parent Task' },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 'child', title: 'Child Task', parent_task_id: 'parent' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks?parent_task_id=parent',
      });
      expect(response.statusCode).toBe(200);
      const tasks = response.json();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toBe('child');
    });

    it('should filter tasks by tags', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1', tags: ['frontend', 'urgent'] },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't2', title: 'Task 2', tags: ['backend'] },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks?tags=frontend',
      });
      expect(response.statusCode).toBe(200);
      const tasks = response.json();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toBe('t1');
    });

    it('should filter tasks by multiple comma-separated tags', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1', tags: ['frontend'] },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't2', title: 'Task 2', tags: ['backend'] },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't3', title: 'Task 3', tags: ['docs'] },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks?tags=frontend,backend',
      });
      expect(response.statusCode).toBe(200);
      const tasks = response.json();
      expect(tasks).toHaveLength(2);
    });
  });

  describe('POST /api/tasks', () => {
    it('should create a task with minimal fields', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'My Task' },
      });
      expect(response.statusCode).toBe(201);
      const task = response.json();
      expect(task.id).toBe('t1');
      expect(task.title).toBe('My Task');
      expect(task.status).toBe('open');
      expect(task.priority).toBe('medium');
      expect(task.description).toBeNull();
      expect(task.created_by).toBeNull();
      expect(task.assigned_to).toBeNull();
      expect(task.parent_task_id).toBeNull();
      expect(task.tags).toBeNull();
      expect(task.context).toBeNull();
    });

    it('should create a task with all fields', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: {
          id: 't1',
          title: 'Full Task',
          description: 'A detailed description',
          priority: 'high',
          created_by: 'agent-1',
          parent_task_id: null,
          tags: ['frontend', 'urgent'],
          context: 'Some context here',
        },
      });
      expect(response.statusCode).toBe(201);
      const task = response.json();
      expect(task.id).toBe('t1');
      expect(task.title).toBe('Full Task');
      expect(task.description).toBe('A detailed description');
      expect(task.priority).toBe('high');
      expect(task.created_by).toBe('agent-1');
      expect(JSON.parse(task.tags)).toEqual(['frontend', 'urgent']);
      expect(task.context).toBe('Some context here');
    });
  });

  describe('GET /api/tasks/board', () => {
    it('should return empty board when no tasks exist', async () => {
      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks/board',
      });
      expect(response.statusCode).toBe(200);
      const board = response.json();
      expect(board.total).toBe(0);
      expect(board.byStatus).toEqual({});
      expect(board.byPriority).toEqual({});
      expect(board.recentlyUpdated).toEqual([]);
    });

    it('should return board summary with tasks', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1', priority: 'high' },
      });
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't2', title: 'Task 2', priority: 'low' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks/board',
      });
      expect(response.statusCode).toBe(200);
      const board = response.json();
      expect(board.total).toBe(2);
      expect(board.byStatus.open).toBe(2);
      expect(board.byPriority.high).toBe(1);
      expect(board.byPriority.low).toBe(1);
      expect(board.recentlyUpdated).toHaveLength(2);
    });
  });

  describe('GET /api/tasks/:id', () => {
    it('should return a task with its updates', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks/t1',
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.id).toBe('t1');
      expect(body.title).toBe('Task 1');
      expect(body.updates).toBeDefined();
      expect(Array.isArray(body.updates)).toBe(true);
    });

    it('should return 404 for non-existent task', async () => {
      const response = await server.inject({
        method: 'GET',
        url: '/api/tasks/nonexistent',
      });
      expect(response.statusCode).toBe(404);
      const body = response.json();
      expect(body.error).toBe('Task not found');
    });
  });

  describe('PATCH /api/tasks/:id', () => {
    it('should update a task title', async () => {
      const createResp = await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Original Title' },
      });
      const created = createResp.json();

      const response = await server.inject({
        method: 'PATCH',
        url: '/api/tasks/t1',
        payload: {
          expected_updated_at: created.updated_at,
          title: 'Updated Title',
        },
      });
      expect(response.statusCode).toBe(200);
      const task = response.json();
      expect(task.title).toBe('Updated Title');
    });

    it('should update task status', async () => {
      const createResp = await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1' },
      });
      const created = createResp.json();

      const response = await server.inject({
        method: 'PATCH',
        url: '/api/tasks/t1',
        payload: {
          expected_updated_at: created.updated_at,
          status: 'in_progress',
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe('in_progress');
    });

    it('should update task tags', async () => {
      const createResp = await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1', tags: ['old'] },
      });
      const created = createResp.json();

      const response = await server.inject({
        method: 'PATCH',
        url: '/api/tasks/t1',
        payload: {
          expected_updated_at: created.updated_at,
          tags: ['new', 'updated'],
        },
      });
      expect(response.statusCode).toBe(200);
      const task = response.json();
      expect(JSON.parse(task.tags)).toEqual(['new', 'updated']);
    });

    it('should return 409 on optimistic concurrency conflict', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Task 1' },
      });

      const response = await server.inject({
        method: 'PATCH',
        url: '/api/tasks/t1',
        payload: {
          expected_updated_at: '1999-01-01T00:00:00Z',
          title: 'Should Fail',
        },
      });
      expect(response.statusCode).toBe(409);
      const body = response.json();
      expect(body.error).toContain('Conflict');
    });

    it('should return 409 for non-existent task', async () => {
      const response = await server.inject({
        method: 'PATCH',
        url: '/api/tasks/nonexistent',
        payload: {
          expected_updated_at: '2024-01-01T00:00:00Z',
          title: 'No such task',
        },
      });
      expect(response.statusCode).toBe(409);
    });

    it('should record task updates in history', async () => {
      const createResp = await server.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: { id: 't1', title: 'Original' },
      });
      const created = createResp.json();

      await server.inject({
        method: 'PATCH',
        url: '/api/tasks/t1',
        payload: {
          expected_updated_at: created.updated_at,
          title: 'Modified',
        },
      });

      const getResp = await server.inject({
        method: 'GET',
        url: '/api/tasks/t1',
      });
      const task = getResp.json();
      expect(task.updates.length).toBeGreaterThan(0);
      const titleUpdate = task.updates.find(
        (u: { field: string }) => u.field === 'title',
      );
      expect(titleUpdate).toBeDefined();
      expect(titleUpdate.old_value).toBe('Original');
      expect(titleUpdate.new_value).toBe('Modified');
    });
  });

  // ── Brief Endpoints ─────────────────────────────────────────────────────

  describe('GET /api/briefs', () => {
    it('should return empty array when no briefs exist', async () => {
      const response = await server.inject({ method: 'GET', url: '/api/briefs' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });

    it('should return all briefs', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b1', title: 'Brief 1', content: 'Content 1' },
      });
      await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b2', title: 'Brief 2', content: 'Content 2' },
      });

      const response = await server.inject({ method: 'GET', url: '/api/briefs' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });
  });

  describe('POST /api/briefs', () => {
    it('should create a brief with minimal fields', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b1', title: 'My Brief', content: 'Brief content here' },
      });
      expect(response.statusCode).toBe(201);
      const brief = response.json();
      expect(brief.id).toBe('b1');
      expect(brief.title).toBe('My Brief');
      expect(brief.content).toBe('Brief content here');
      expect(brief.tags).toBeNull();
      expect(brief.created_by).toBeNull();
    });

    it('should create a brief with all fields', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: {
          id: 'b1',
          title: 'Full Brief',
          content: 'Detailed content',
          tags: ['architecture', 'design'],
          created_by: 'agent-1',
        },
      });
      expect(response.statusCode).toBe(201);
      const brief = response.json();
      expect(brief.id).toBe('b1');
      expect(brief.title).toBe('Full Brief');
      expect(brief.content).toBe('Detailed content');
      expect(JSON.parse(brief.tags)).toEqual(['architecture', 'design']);
      expect(brief.created_by).toBe('agent-1');
    });

    it('should upsert an existing brief', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b1', title: 'Original', content: 'Original content' },
      });
      const response = await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b1', title: 'Updated', content: 'Updated content' },
      });
      expect(response.statusCode).toBe(201);
      const brief = response.json();
      expect(brief.title).toBe('Updated');
      expect(brief.content).toBe('Updated content');

      // Confirm only one brief exists
      const listResp = await server.inject({ method: 'GET', url: '/api/briefs' });
      expect(listResp.json()).toHaveLength(1);
    });
  });

  describe('GET /api/briefs/:id', () => {
    it('should return a brief by id', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b1', title: 'Brief 1', content: 'Content' },
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/briefs/b1',
      });
      expect(response.statusCode).toBe(200);
      const brief = response.json();
      expect(brief.id).toBe('b1');
      expect(brief.title).toBe('Brief 1');
    });

    it('should return 404 for non-existent brief', async () => {
      const response = await server.inject({
        method: 'GET',
        url: '/api/briefs/nonexistent',
      });
      expect(response.statusCode).toBe(404);
      const body = response.json();
      expect(body.error).toBe('Brief not found');
    });
  });

  describe('DELETE /api/briefs/:id', () => {
    it('should delete an existing brief', async () => {
      await server.inject({
        method: 'POST',
        url: '/api/briefs',
        payload: { id: 'b1', title: 'Brief 1', content: 'Content' },
      });

      const response = await server.inject({
        method: 'DELETE',
        url: '/api/briefs/b1',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ success: true });

      // Confirm it's gone
      const getResp = await server.inject({
        method: 'GET',
        url: '/api/briefs/b1',
      });
      expect(getResp.statusCode).toBe(404);
    });

    it('should return 404 when deleting non-existent brief', async () => {
      const response = await server.inject({
        method: 'DELETE',
        url: '/api/briefs/nonexistent',
      });
      expect(response.statusCode).toBe(404);
      const body = response.json();
      expect(body.error).toBe('Brief not found');
    });
  });
});
