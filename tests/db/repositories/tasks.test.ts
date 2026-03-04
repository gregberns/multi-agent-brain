import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../../src/db/connection.js';
import { runMigrations } from '../../../src/db/migrate.js';
import {
  taskRepository,
  type TaskRow,
} from '../../../src/db/repositories/tasks.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

function makeTask(
  overrides: Partial<Omit<TaskRow, 'created_at' | 'updated_at' | 'completed_at'>> = {},
): Omit<TaskRow, 'created_at' | 'updated_at' | 'completed_at'> {
  return {
    id: 'task-001',
    title: 'Test task',
    description: 'A test task description',
    status: 'open',
    priority: 'medium',
    created_by: 'agent-1',
    assigned_to: null,
    parent_task_id: null,
    tags: null,
    context: null,
    ...overrides,
  };
}

describe('Task repository', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
  });

  afterEach(() => {
    db.close();
  });

  // ── createTask / getTask ────────────────────────────────────────────────

  it('should create and retrieve a task', () => {
    const task = makeTask();
    taskRepository.createTask(db, task);

    const result = taskRepository.getTask(db, 'task-001');
    expect(result).toBeDefined();
    expect(result!.id).toBe('task-001');
    expect(result!.title).toBe('Test task');
    expect(result!.description).toBe('A test task description');
    expect(result!.status).toBe('open');
    expect(result!.priority).toBe('medium');
    expect(result!.created_by).toBe('agent-1');
    expect(result!.assigned_to).toBeNull();
    expect(result!.parent_task_id).toBeNull();
    expect(result!.tags).toBeNull();
    expect(result!.context).toBeNull();
    expect(result!.created_at).toBeDefined();
    expect(result!.updated_at).toBeDefined();
    expect(result!.completed_at).toBeNull();
  });

  it('should return undefined for non-existent task', () => {
    const result = taskRepository.getTask(db, 'nonexistent');
    expect(result).toBeUndefined();
  });

  it('should handle null optional fields', () => {
    const task = makeTask({
      description: null,
      created_by: null,
      assigned_to: null,
      parent_task_id: null,
      tags: null,
      context: null,
    });
    taskRepository.createTask(db, task);

    const result = taskRepository.getTask(db, 'task-001');
    expect(result!.description).toBeNull();
    expect(result!.created_by).toBeNull();
    expect(result!.assigned_to).toBeNull();
    expect(result!.parent_task_id).toBeNull();
    expect(result!.tags).toBeNull();
    expect(result!.context).toBeNull();
  });

  // ── listTasks ─────────────────────────────────────────────────────────

  it('should list all tasks ordered by created_at DESC', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', title: 'First' }));
    taskRepository.createTask(db, makeTask({ id: 't2', title: 'Second' }));
    taskRepository.createTask(db, makeTask({ id: 't3', title: 'Third' }));

    const all = taskRepository.listTasks(db);
    expect(all).toHaveLength(3);
    // Most recently created comes first (t3 inserted last)
    expect(all[0].id).toBe('t3');
    expect(all[1].id).toBe('t2');
    expect(all[2].id).toBe('t1');
  });

  it('should filter tasks by status', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', status: 'open' }));
    taskRepository.createTask(db, makeTask({ id: 't2', status: 'in_progress' }));
    taskRepository.createTask(db, makeTask({ id: 't3', status: 'open' }));

    const open = taskRepository.listTasks(db, { status: 'open' });
    expect(open).toHaveLength(2);
    expect(open.every((t) => t.status === 'open')).toBe(true);

    const inProgress = taskRepository.listTasks(db, { status: 'in_progress' });
    expect(inProgress).toHaveLength(1);
    expect(inProgress[0].id).toBe('t2');
  });

  it('should filter tasks by priority', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', priority: 'high' }));
    taskRepository.createTask(db, makeTask({ id: 't2', priority: 'low' }));
    taskRepository.createTask(db, makeTask({ id: 't3', priority: 'high' }));

    const high = taskRepository.listTasks(db, { priority: 'high' });
    expect(high).toHaveLength(2);
    expect(high.every((t) => t.priority === 'high')).toBe(true);
  });

  it('should filter tasks by assigned_to', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', assigned_to: 'alice' }));
    taskRepository.createTask(db, makeTask({ id: 't2', assigned_to: 'bob' }));
    taskRepository.createTask(db, makeTask({ id: 't3', assigned_to: 'alice' }));

    const alice = taskRepository.listTasks(db, { assigned_to: 'alice' });
    expect(alice).toHaveLength(2);
    expect(alice.every((t) => t.assigned_to === 'alice')).toBe(true);
  });

  it('should filter top-level tasks (parent_task_id is null)', () => {
    taskRepository.createTask(db, makeTask({ id: 'parent', parent_task_id: null }));
    taskRepository.createTask(db, makeTask({ id: 'child', parent_task_id: 'parent' }));

    const topLevel = taskRepository.listTasks(db, { parent_task_id: null });
    expect(topLevel).toHaveLength(1);
    expect(topLevel[0].id).toBe('parent');
  });

  it('should filter tasks by parent_task_id', () => {
    taskRepository.createTask(db, makeTask({ id: 'parent', parent_task_id: null }));
    taskRepository.createTask(db, makeTask({ id: 'child1', parent_task_id: 'parent' }));
    taskRepository.createTask(db, makeTask({ id: 'child2', parent_task_id: 'parent' }));
    taskRepository.createTask(db, makeTask({ id: 'other', parent_task_id: null }));

    const children = taskRepository.listTasks(db, { parent_task_id: 'parent' });
    expect(children).toHaveLength(2);
    expect(children.every((t) => t.parent_task_id === 'parent')).toBe(true);
  });

  it('should filter tasks by tags (ANY match)', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', tags: JSON.stringify(['frontend', 'bug']) }));
    taskRepository.createTask(db, makeTask({ id: 't2', tags: JSON.stringify(['backend', 'feature']) }));
    taskRepository.createTask(db, makeTask({ id: 't3', tags: JSON.stringify(['frontend', 'feature']) }));
    taskRepository.createTask(db, makeTask({ id: 't4', tags: null }));

    const frontend = taskRepository.listTasks(db, { tags: ['frontend'] });
    expect(frontend).toHaveLength(2);
    expect(frontend.map((t) => t.id).sort()).toEqual(['t1', 't3']);

    const bugOrBackend = taskRepository.listTasks(db, { tags: ['bug', 'backend'] });
    expect(bugOrBackend).toHaveLength(2);
    expect(bugOrBackend.map((t) => t.id).sort()).toEqual(['t1', 't2']);
  });

  it('should combine multiple filters', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', status: 'open', priority: 'high', assigned_to: 'alice' }));
    taskRepository.createTask(db, makeTask({ id: 't2', status: 'open', priority: 'low', assigned_to: 'alice' }));
    taskRepository.createTask(db, makeTask({ id: 't3', status: 'done', priority: 'high', assigned_to: 'alice' }));
    taskRepository.createTask(db, makeTask({ id: 't4', status: 'open', priority: 'high', assigned_to: 'bob' }));

    const result = taskRepository.listTasks(db, {
      status: 'open',
      priority: 'high',
      assigned_to: 'alice',
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('t1');
  });

  it('should return all tasks when no filter is provided', () => {
    taskRepository.createTask(db, makeTask({ id: 't1' }));
    taskRepository.createTask(db, makeTask({ id: 't2' }));

    const all = taskRepository.listTasks(db);
    expect(all).toHaveLength(2);
  });

  // ── updateTask ────────────────────────────────────────────────────────

  it('should update a task with matching updated_at (optimistic concurrency)', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    const result = taskRepository.updateTask(
      db,
      'task-001',
      { title: 'Updated title', priority: 'high' },
      task.updated_at,
    );
    expect(result.updated).toBe(true);

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.title).toBe('Updated title');
    expect(updated.priority).toBe('high');
    // updated_at is refreshed (may be same second in fast tests, just verify it exists)
    expect(updated.updated_at).toBeDefined();
  });

  it('should reject update when updated_at does not match (optimistic concurrency)', () => {
    taskRepository.createTask(db, makeTask());

    const result = taskRepository.updateTask(
      db,
      'task-001',
      { title: 'Should not apply' },
      '1999-01-01 00:00:00',
    );
    expect(result.updated).toBe(false);

    const task = taskRepository.getTask(db, 'task-001')!;
    expect(task.title).toBe('Test task'); // unchanged
  });

  it('should set completed_at when status becomes done', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;
    expect(task.completed_at).toBeNull();

    const result = taskRepository.updateTask(
      db,
      'task-001',
      { status: 'done' },
      task.updated_at,
    );
    expect(result.updated).toBe(true);

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.completed_at).toBeDefined();
    expect(updated.completed_at).not.toBeNull();
    expect(updated.status).toBe('done');
  });

  it('should not set completed_at for non-done status updates', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    taskRepository.updateTask(
      db,
      'task-001',
      { status: 'in_progress' },
      task.updated_at,
    );

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.completed_at).toBeNull();
    expect(updated.status).toBe('in_progress');
  });

  it('should record changes in task_updates table', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    taskRepository.updateTask(
      db,
      'task-001',
      { title: 'New title', status: 'in_progress' },
      task.updated_at,
    );

    const updates = taskRepository.getTaskUpdates(db, 'task-001');
    expect(updates.length).toBeGreaterThanOrEqual(2);

    const titleUpdate = updates.find((u) => u.field === 'title');
    expect(titleUpdate).toBeDefined();
    expect(titleUpdate!.old_value).toBe('Test task');
    expect(titleUpdate!.new_value).toBe('New title');

    const statusUpdate = updates.find((u) => u.field === 'status');
    expect(statusUpdate).toBeDefined();
    expect(statusUpdate!.old_value).toBe('open');
    expect(statusUpdate!.new_value).toBe('in_progress');
  });

  it('should not record task_updates when value has not changed', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    taskRepository.updateTask(
      db,
      'task-001',
      { title: 'Test task' }, // same value as original
      task.updated_at,
    );

    const updates = taskRepository.getTaskUpdates(db, 'task-001');
    const titleUpdate = updates.find((u) => u.field === 'title');
    expect(titleUpdate).toBeUndefined();
  });

  it('should update description field', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    taskRepository.updateTask(
      db,
      'task-001',
      { description: 'Updated description' },
      task.updated_at,
    );

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.description).toBe('Updated description');
  });

  it('should update assigned_to field', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    taskRepository.updateTask(
      db,
      'task-001',
      { assigned_to: 'agent-2' },
      task.updated_at,
    );

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.assigned_to).toBe('agent-2');
  });

  it('should update context field', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    taskRepository.updateTask(
      db,
      'task-001',
      { context: 'some-context-data' },
      task.updated_at,
    );

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.context).toBe('some-context-data');
  });

  it('should update tags field', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    const newTags = JSON.stringify(['urgent', 'frontend']);
    taskRepository.updateTask(
      db,
      'task-001',
      { tags: newTags },
      task.updated_at,
    );

    const updated = taskRepository.getTask(db, 'task-001')!;
    expect(updated.tags).toBe(newTags);
  });

  // ── getTaskUpdates ────────────────────────────────────────────────────

  it('should return empty array when no updates exist', () => {
    taskRepository.createTask(db, makeTask());
    const updates = taskRepository.getTaskUpdates(db, 'task-001');
    expect(updates).toEqual([]);
  });

  it('should return updates ordered by created_at ASC', () => {
    taskRepository.createTask(db, makeTask());
    const task = taskRepository.getTask(db, 'task-001')!;

    // First update
    taskRepository.updateTask(db, 'task-001', { title: 'Title v2' }, task.updated_at);

    const afterFirst = taskRepository.getTask(db, 'task-001')!;

    // Second update
    taskRepository.updateTask(db, 'task-001', { title: 'Title v3' }, afterFirst.updated_at);

    const updates = taskRepository.getTaskUpdates(db, 'task-001');
    expect(updates).toHaveLength(2);
    expect(updates[0].new_value).toBe('Title v2');
    expect(updates[1].new_value).toBe('Title v3');
  });

  // ── getTaskBoard ──────────────────────────────────────────────────────

  it('should return correct board summary', () => {
    taskRepository.createTask(db, makeTask({ id: 't1', status: 'open', priority: 'high' }));
    taskRepository.createTask(db, makeTask({ id: 't2', status: 'open', priority: 'medium' }));
    taskRepository.createTask(db, makeTask({ id: 't3', status: 'in_progress', priority: 'high' }));
    taskRepository.createTask(db, makeTask({ id: 't4', status: 'done', priority: 'low' }));
    taskRepository.createTask(db, makeTask({ id: 't5', status: 'cancelled', priority: 'medium' }));

    const board = taskRepository.getTaskBoard(db);

    expect(board.total).toBe(5);

    expect(board.byStatus['open']).toBe(2);
    expect(board.byStatus['in_progress']).toBe(1);
    expect(board.byStatus['done']).toBe(1);
    expect(board.byStatus['cancelled']).toBe(1);

    expect(board.byPriority['high']).toBe(2);
    expect(board.byPriority['medium']).toBe(2);
    expect(board.byPriority['low']).toBe(1);

    expect(board.recentlyUpdated).toHaveLength(5);
  });

  it('should return empty board when no tasks exist', () => {
    const board = taskRepository.getTaskBoard(db);

    expect(board.total).toBe(0);
    expect(board.byStatus).toEqual({});
    expect(board.byPriority).toEqual({});
    expect(board.recentlyUpdated).toEqual([]);
  });

  it('should limit recentlyUpdated to 10 tasks', () => {
    for (let i = 1; i <= 15; i++) {
      taskRepository.createTask(db, makeTask({ id: `t${i}`, title: `Task ${i}` }));
    }

    const board = taskRepository.getTaskBoard(db);
    expect(board.total).toBe(15);
    expect(board.recentlyUpdated).toHaveLength(10);
  });

  // ── Subtask hierarchy ─────────────────────────────────────────────────

  it('should support subtask hierarchy via parent_task_id', () => {
    taskRepository.createTask(db, makeTask({ id: 'epic-1', title: 'Epic', parent_task_id: null }));
    taskRepository.createTask(db, makeTask({ id: 'sub-1', title: 'Subtask 1', parent_task_id: 'epic-1' }));
    taskRepository.createTask(db, makeTask({ id: 'sub-2', title: 'Subtask 2', parent_task_id: 'epic-1' }));
    taskRepository.createTask(db, makeTask({ id: 'sub-sub', title: 'Sub-subtask', parent_task_id: 'sub-1' }));

    // Get children of epic-1
    const children = taskRepository.listTasks(db, { parent_task_id: 'epic-1' });
    expect(children).toHaveLength(2);
    expect(children.map((t) => t.id).sort()).toEqual(['sub-1', 'sub-2']);

    // Get grandchildren
    const grandchildren = taskRepository.listTasks(db, { parent_task_id: 'sub-1' });
    expect(grandchildren).toHaveLength(1);
    expect(grandchildren[0].id).toBe('sub-sub');

    // Top-level only
    const topLevel = taskRepository.listTasks(db, { parent_task_id: null });
    expect(topLevel).toHaveLength(1);
    expect(topLevel[0].id).toBe('epic-1');
  });

  // ── Edge cases ────────────────────────────────────────────────────────

  it('should create a task with all fields populated', () => {
    const task = makeTask({
      id: 'full-task',
      title: 'Full task',
      description: 'Detailed description',
      status: 'in_progress',
      priority: 'critical',
      created_by: 'agent-alpha',
      assigned_to: 'agent-beta',
      parent_task_id: null,
      tags: JSON.stringify(['urgent', 'backend', 'deploy']),
      context: JSON.stringify({ repo: 'my-repo', branch: 'main' }),
    });
    taskRepository.createTask(db, task);

    const result = taskRepository.getTask(db, 'full-task')!;
    expect(result.title).toBe('Full task');
    expect(result.description).toBe('Detailed description');
    expect(result.status).toBe('in_progress');
    expect(result.priority).toBe('critical');
    expect(result.created_by).toBe('agent-alpha');
    expect(result.assigned_to).toBe('agent-beta');
    expect(JSON.parse(result.tags!)).toEqual(['urgent', 'backend', 'deploy']);
    expect(JSON.parse(result.context!)).toEqual({ repo: 'my-repo', branch: 'main' });
  });

  it('should return {updated: false} for non-existent task', () => {
    const result = taskRepository.updateTask(
      db,
      'nonexistent',
      { title: 'Whatever' },
      '2024-01-01 00:00:00',
    );
    expect(result.updated).toBe(false);
  });
});
