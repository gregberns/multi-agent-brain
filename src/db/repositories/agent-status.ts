import type { Database } from '../connection.js';

// ── Row shape (matches the agent_status table) ───────────────────────────────

export interface AgentStatusRow {
  session_id: string;
  project_path: string;
  status: string;
  last_activity: string;
  current_task: string | null;
  model: string | null;
  slug: string | null;
  git_branch: string | null;
  total_input_tokens: number;
  total_output_tokens: number;
  updated_at?: string;
}

// ── Filter for listing agent statuses ────────────────────────────────────────

export interface AgentStatusFilter {
  status?: string;
}

// ── Repository interface ─────────────────────────────────────────────────────

export interface AgentStatusRepository {
  upsertAgentStatus(db: Database, status: AgentStatusRow): void;
  getAgentStatus(db: Database, sessionId: string): AgentStatusRow | undefined;
  listAgentStatuses(db: Database, filter?: AgentStatusFilter): AgentStatusRow[];
  updateStatus(db: Database, sessionId: string, status: string, currentTask?: string): void;
}

// ── Implementation ───────────────────────────────────────────────────────────

export const agentStatusRepository: AgentStatusRepository = {
  upsertAgentStatus(db: Database, status: AgentStatusRow): void {
    db.run(
      `INSERT INTO agent_status (
        session_id, project_path, status, last_activity, current_task,
        model, slug, git_branch, total_input_tokens, total_output_tokens
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        project_path        = excluded.project_path,
        status              = excluded.status,
        last_activity       = excluded.last_activity,
        current_task        = excluded.current_task,
        model               = excluded.model,
        slug                = excluded.slug,
        git_branch          = excluded.git_branch,
        total_input_tokens  = excluded.total_input_tokens,
        total_output_tokens = excluded.total_output_tokens,
        updated_at          = datetime('now')`,
      [
        status.session_id,
        status.project_path,
        status.status,
        status.last_activity,
        status.current_task,
        status.model,
        status.slug,
        status.git_branch,
        status.total_input_tokens,
        status.total_output_tokens,
      ],
    );
  },

  getAgentStatus(db: Database, sessionId: string): AgentStatusRow | undefined {
    return db.get<AgentStatusRow>('SELECT * FROM agent_status WHERE session_id = ?', [sessionId]);
  },

  listAgentStatuses(db: Database, filter?: AgentStatusFilter): AgentStatusRow[] {
    if (filter?.status) {
      return db.all<AgentStatusRow>(
        'SELECT * FROM agent_status WHERE status = ? ORDER BY last_activity DESC',
        [filter.status],
      );
    }
    return db.all<AgentStatusRow>('SELECT * FROM agent_status ORDER BY last_activity DESC');
  },

  updateStatus(db: Database, sessionId: string, status: string, currentTask?: string): void {
    db.run(
      `UPDATE agent_status
       SET status = ?, current_task = ?, updated_at = datetime('now')
       WHERE session_id = ?`,
      [status, currentTask ?? null, sessionId],
    );
  },
};
