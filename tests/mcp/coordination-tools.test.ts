import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { taskRepository } from '../../src/db/repositories/tasks.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Parse the JSON text from a tool result */
function parseResult(result: { content: unknown }): unknown {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0].text);
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('Coordination MCP tools', () => {
  let db: Database;
  let client: Client;

  beforeEach(async () => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);

    const mcpServer = createMcpServer(db);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    client = new Client({ name: 'test-client', version: '1.0.0' });

    await mcpServer.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(() => {
    db.close();
  });

  // ── Tool registration ───────────────────────────────────────────────────

  it('should register all 6 coordination tools', async () => {
    const { tools } = await client.listTools();
    const toolNames = tools.map((t) => t.name);
    expect(toolNames).toContain('create_task');
    expect(toolNames).toContain('list_tasks');
    expect(toolNames).toContain('update_task');
    expect(toolNames).toContain('get_task_board');
    expect(toolNames).toContain('get_project_brief');
    expect(toolNames).toContain('set_project_brief');
  });

  // ── create_task ─────────────────────────────────────────────────────────

  describe('create_task', () => {
    it('should create a task with required fields', async () => {
      const result = await client.callTool({
        name: 'create_task',
        arguments: { id: 't1', title: 'My task' },
      });
      const task = parseResult(result) as Record<string, unknown>;
      expect(task.id).toBe('t1');
      expect(task.title).toBe('My task');
      expect(task.status).toBe('open');
      expect(task.priority).toBe('medium');
    });

    it('should create a task with all optional fields', async () => {
      const result = await client.callTool({
        name: 'create_task',
        arguments: {
          id: 't2',
          title: 'Full task',
          description: 'A detailed description',
          priority: 'high',
          created_by: 'agent-x',
          parent_task_id: undefined,
          tags: ['frontend', 'urgent'],
          context: '{"repo":"my-repo"}',
        },
      });
      const task = parseResult(result) as Record<string, unknown>;
      expect(task.id).toBe('t2');
      expect(task.description).toBe('A detailed description');
      expect(task.priority).toBe('high');
      expect(task.created_by).toBe('agent-x');
      expect(JSON.parse(task.tags as string)).toEqual(['frontend', 'urgent']);
      expect(task.context).toBe('{"repo":"my-repo"}');
    });
  });

  // ── list_tasks ──────────────────────────────────────────────────────────

  describe('list_tasks', () => {
    it('should return empty array when no tasks exist', async () => {
      const result = await client.callTool({ name: 'list_tasks', arguments: {} });
      const tasks = parseResult(result) as unknown[];
      expect(tasks).toEqual([]);
    });

    it('should list all tasks', async () => {
      await client.callTool({ name: 'create_task', arguments: { id: 't1', title: 'Task 1' } });
      await client.callTool({ name: 'create_task', arguments: { id: 't2', title: 'Task 2' } });

      const result = await client.callTool({ name: 'list_tasks', arguments: {} });
      const tasks = parseResult(result) as unknown[];
      expect(tasks).toHaveLength(2);
    });

    it('should filter tasks by status', async () => {
      await client.callTool({ name: 'create_task', arguments: { id: 't1', title: 'Task 1' } });
      await client.callTool({ name: 'create_task', arguments: { id: 't2', title: 'Task 2' } });

      // Update one task to in_progress
      const task = taskRepository.getTask(db, 't1')!;
      taskRepository.updateTask(db, 't1', { status: 'in_progress' }, task.updated_at);

      const result = await client.callTool({
        name: 'list_tasks',
        arguments: { status: 'open' },
      });
      const tasks = parseResult(result) as Array<{ status: string }>;
      expect(tasks).toHaveLength(1);
      expect(tasks[0].status).toBe('open');
    });

    it('should filter tasks by priority', async () => {
      await client.callTool({
        name: 'create_task',
        arguments: { id: 't1', title: 'Task 1', priority: 'high' },
      });
      await client.callTool({
        name: 'create_task',
        arguments: { id: 't2', title: 'Task 2', priority: 'low' },
      });

      const result = await client.callTool({
        name: 'list_tasks',
        arguments: { priority: 'high' },
      });
      const tasks = parseResult(result) as Array<{ id: string }>;
      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toBe('t1');
    });

    it('should filter tasks by tags', async () => {
      await client.callTool({
        name: 'create_task',
        arguments: { id: 't1', title: 'Task 1', tags: ['backend'] },
      });
      await client.callTool({
        name: 'create_task',
        arguments: { id: 't2', title: 'Task 2', tags: ['frontend'] },
      });

      const result = await client.callTool({
        name: 'list_tasks',
        arguments: { tags: ['backend'] },
      });
      const tasks = parseResult(result) as Array<{ id: string }>;
      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toBe('t1');
    });
  });

  // ── update_task ─────────────────────────────────────────────────────────

  describe('update_task', () => {
    it('should update a task with matching expected_updated_at', async () => {
      await client.callTool({ name: 'create_task', arguments: { id: 't1', title: 'Original' } });
      const task = taskRepository.getTask(db, 't1')!;

      const result = await client.callTool({
        name: 'update_task',
        arguments: {
          id: 't1',
          expected_updated_at: task.updated_at,
          title: 'Updated',
          status: 'in_progress',
        },
      });
      const updated = parseResult(result) as Record<string, unknown>;
      expect(updated.title).toBe('Updated');
      expect(updated.status).toBe('in_progress');
    });

    it('should return error on concurrent modification', async () => {
      await client.callTool({ name: 'create_task', arguments: { id: 't1', title: 'Original' } });

      const result = await client.callTool({
        name: 'update_task',
        arguments: {
          id: 't1',
          expected_updated_at: '1999-01-01 00:00:00',
          title: 'Should fail',
        },
      });
      const body = parseResult(result) as Record<string, unknown>;
      expect(body.error).toBeDefined();
      expect((body.error as string).toLowerCase()).toContain('concurrent');
    });

    it('should update tags via JSON.stringify', async () => {
      await client.callTool({ name: 'create_task', arguments: { id: 't1', title: 'Taggable' } });
      const task = taskRepository.getTask(db, 't1')!;

      await client.callTool({
        name: 'update_task',
        arguments: {
          id: 't1',
          expected_updated_at: task.updated_at,
          tags: ['new-tag-1', 'new-tag-2'],
        },
      });

      const updated = taskRepository.getTask(db, 't1')!;
      expect(JSON.parse(updated.tags!)).toEqual(['new-tag-1', 'new-tag-2']);
    });
  });

  // ── get_task_board ──────────────────────────────────────────────────────

  describe('get_task_board', () => {
    it('should return empty board when no tasks exist', async () => {
      const result = await client.callTool({ name: 'get_task_board', arguments: {} });
      const board = parseResult(result) as Record<string, unknown>;
      expect(board.total).toBe(0);
      expect(board.byStatus).toEqual({});
      expect(board.byPriority).toEqual({});
      expect(board.recentlyUpdated).toEqual([]);
    });

    it('should return counts by status and priority', async () => {
      await client.callTool({ name: 'create_task', arguments: { id: 't1', title: 'A', priority: 'high' } });
      await client.callTool({ name: 'create_task', arguments: { id: 't2', title: 'B', priority: 'low' } });
      await client.callTool({ name: 'create_task', arguments: { id: 't3', title: 'C', priority: 'high' } });

      const result = await client.callTool({ name: 'get_task_board', arguments: {} });
      const board = parseResult(result) as {
        total: number;
        byStatus: Record<string, number>;
        byPriority: Record<string, number>;
        recentlyUpdated: unknown[];
      };
      expect(board.total).toBe(3);
      expect(board.byStatus['open']).toBe(3);
      expect(board.byPriority['high']).toBe(2);
      expect(board.byPriority['low']).toBe(1);
      expect(board.recentlyUpdated).toHaveLength(3);
    });
  });

  // ── get_project_brief ──────────────────────────────────────────────────

  describe('get_project_brief', () => {
    it('should return empty array when no briefs exist', async () => {
      const result = await client.callTool({ name: 'get_project_brief', arguments: {} });
      const briefs = parseResult(result) as unknown[];
      expect(briefs).toEqual([]);
    });

    it('should return a brief by ID', async () => {
      await client.callTool({
        name: 'set_project_brief',
        arguments: { id: 'b1', title: 'Brief 1', content: 'Content here' },
      });

      const result = await client.callTool({
        name: 'get_project_brief',
        arguments: { id: 'b1' },
      });
      const brief = parseResult(result) as Record<string, unknown>;
      expect(brief.id).toBe('b1');
      expect(brief.title).toBe('Brief 1');
      expect(brief.content).toBe('Content here');
    });

    it('should return not-found error for missing brief', async () => {
      const result = await client.callTool({
        name: 'get_project_brief',
        arguments: { id: 'nonexistent' },
      });
      const body = parseResult(result) as Record<string, unknown>;
      expect(body.error).toBeDefined();
      expect((body.error as string)).toContain('not found');
    });

    it('should list all briefs when no ID is provided', async () => {
      await client.callTool({
        name: 'set_project_brief',
        arguments: { id: 'b1', title: 'Brief 1', content: 'C1' },
      });
      await client.callTool({
        name: 'set_project_brief',
        arguments: { id: 'b2', title: 'Brief 2', content: 'C2' },
      });

      const result = await client.callTool({ name: 'get_project_brief', arguments: {} });
      const briefs = parseResult(result) as unknown[];
      expect(briefs).toHaveLength(2);
    });
  });

  // ── set_project_brief ──────────────────────────────────────────────────

  describe('set_project_brief', () => {
    it('should create a new brief', async () => {
      const result = await client.callTool({
        name: 'set_project_brief',
        arguments: {
          id: 'b1',
          title: 'Project Alpha',
          content: 'This project is about...',
          tags: ['alpha', 'v1'],
          created_by: 'agent-y',
        },
      });
      const body = parseResult(result) as { ok: boolean; brief: Record<string, unknown> };
      expect(body.ok).toBe(true);
      expect(body.brief.id).toBe('b1');
      expect(body.brief.title).toBe('Project Alpha');
      expect(body.brief.content).toBe('This project is about...');
      expect(JSON.parse(body.brief.tags as string)).toEqual(['alpha', 'v1']);
      expect(body.brief.created_by).toBe('agent-y');
    });

    it('should update an existing brief (upsert)', async () => {
      await client.callTool({
        name: 'set_project_brief',
        arguments: { id: 'b1', title: 'V1', content: 'Old content' },
      });

      const result = await client.callTool({
        name: 'set_project_brief',
        arguments: { id: 'b1', title: 'V2', content: 'New content' },
      });
      const body = parseResult(result) as { ok: boolean; brief: Record<string, unknown> };
      expect(body.ok).toBe(true);
      expect(body.brief.title).toBe('V2');
      expect(body.brief.content).toBe('New content');
    });
  });
});
