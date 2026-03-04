import type { Database } from '../connection.js';

// ── Row shapes (match the tasks / task_updates tables) ──────────────────────

export interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  created_by: string | null;
  assigned_to: string | null;
  parent_task_id: string | null;
  tags: string | null; // JSON array
  context: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface TaskUpdateRow {
  id?: number;
  task_id: string;
  session_id: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  note: string | null;
  created_at: string;
}

// ── Filter for listing tasks ────────────────────────────────────────────────

export interface TaskFilter {
  status?: string;
  priority?: string;
  assigned_to?: string;
  parent_task_id?: string | null; // null means top-level tasks only
  tags?: string[]; // filter tasks that contain ANY of these tags
}

// ── Repository interface ────────────────────────────────────────────────────

export interface TaskRepository {
  createTask(
    db: Database,
    task: Omit<TaskRow, 'created_at' | 'updated_at' | 'completed_at'>,
  ): void;
  getTask(db: Database, id: string): TaskRow | undefined;
  listTasks(db: Database, filter?: TaskFilter): TaskRow[];
  updateTask(
    db: Database,
    id: string,
    updates: Partial<
      Pick<TaskRow, 'title' | 'description' | 'status' | 'priority' | 'assigned_to' | 'context' | 'tags'>
    >,
    expectedUpdatedAt: string,
  ): { updated: boolean };
  getTaskUpdates(db: Database, taskId: string): TaskUpdateRow[];
  getTaskBoard(
    db: Database,
  ): {
    total: number;
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
    recentlyUpdated: TaskRow[];
  };
}

// ── Implementation ──────────────────────────────────────────────────────────

export const taskRepository: TaskRepository = {
  createTask(
    db: Database,
    task: Omit<TaskRow, 'created_at' | 'updated_at' | 'completed_at'>,
  ): void {
    db.run(
      `INSERT INTO tasks (
        id, title, description, status, priority,
        created_by, assigned_to, parent_task_id, tags, context
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.title,
        task.description,
        task.status,
        task.priority,
        task.created_by,
        task.assigned_to,
        task.parent_task_id,
        task.tags,
        task.context,
      ],
    );
  },

  getTask(db: Database, id: string): TaskRow | undefined {
    return db.get<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
  },

  listTasks(db: Database, filter?: TaskFilter): TaskRow[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter?.status) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.priority) {
      conditions.push('priority = ?');
      params.push(filter.priority);
    }
    if (filter?.assigned_to) {
      conditions.push('assigned_to = ?');
      params.push(filter.assigned_to);
    }
    if (filter && 'parent_task_id' in filter) {
      if (filter.parent_task_id === null) {
        conditions.push('parent_task_id IS NULL');
      } else {
        conditions.push('parent_task_id = ?');
        params.push(filter.parent_task_id);
      }
    }
    if (filter?.tags && filter.tags.length > 0) {
      const placeholders = filter.tags.map(() => '?').join(', ');
      conditions.push(
        `EXISTS (SELECT 1 FROM json_each(tags) WHERE json_each.value IN (${placeholders}))`,
      );
      params.push(...filter.tags);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return db.all<TaskRow>(`SELECT * FROM tasks ${where} ORDER BY created_at DESC`, params);
  },

  updateTask(
    db: Database,
    id: string,
    updates: Partial<
      Pick<TaskRow, 'title' | 'description' | 'status' | 'priority' | 'assigned_to' | 'context' | 'tags'>
    >,
    expectedUpdatedAt: string,
  ): { updated: boolean } {
    // Fetch current row for change tracking
    const current = db.get<TaskRow>('SELECT * FROM tasks WHERE id = ? AND updated_at = ?', [
      id,
      expectedUpdatedAt,
    ]);
    if (!current) {
      return { updated: false };
    }

    const setClauses: string[] = [];
    const setParams: unknown[] = [];
    const fieldNames = Object.keys(updates) as (keyof typeof updates)[];

    for (const field of fieldNames) {
      setClauses.push(`${field} = ?`);
      setParams.push(updates[field] ?? null);
    }

    // Always bump updated_at
    setClauses.push("updated_at = datetime('now')");

    // Set completed_at when status becomes 'done'
    if (updates.status === 'done') {
      setClauses.push("completed_at = datetime('now')");
    }

    setParams.push(id, expectedUpdatedAt);

    db.run(
      `UPDATE tasks SET ${setClauses.join(', ')} WHERE id = ? AND updated_at = ?`,
      setParams,
    );

    // Record changes in task_updates
    for (const field of fieldNames) {
      const oldValue = current[field];
      const newValue = updates[field] ?? null;
      if (oldValue !== newValue) {
        db.run(
          `INSERT INTO task_updates (task_id, session_id, field, old_value, new_value, note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, null, field, oldValue ?? null, newValue ?? null, null],
        );
      }
    }

    return { updated: true };
  },

  getTaskUpdates(db: Database, taskId: string): TaskUpdateRow[] {
    return db.all<TaskUpdateRow>(
      'SELECT * FROM task_updates WHERE task_id = ? ORDER BY created_at ASC',
      [taskId],
    );
  },

  getTaskBoard(
    db: Database,
  ): {
    total: number;
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
    recentlyUpdated: TaskRow[];
  } {
    const total =
      db.get<{ count: number }>('SELECT COUNT(*) as count FROM tasks')?.count ?? 0;

    const statusRows = db.all<{ status: string; count: number }>(
      'SELECT status, COUNT(*) as count FROM tasks GROUP BY status',
    );
    const byStatus: Record<string, number> = {};
    for (const row of statusRows) {
      byStatus[row.status] = row.count;
    }

    const priorityRows = db.all<{ priority: string; count: number }>(
      'SELECT priority, COUNT(*) as count FROM tasks GROUP BY priority',
    );
    const byPriority: Record<string, number> = {};
    for (const row of priorityRows) {
      byPriority[row.priority] = row.count;
    }

    const recentlyUpdated = db.all<TaskRow>(
      'SELECT * FROM tasks ORDER BY updated_at DESC LIMIT 10',
    );

    return { total, byStatus, byPriority, recentlyUpdated };
  },
};
