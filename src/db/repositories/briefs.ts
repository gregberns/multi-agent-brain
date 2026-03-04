import type { Database } from '../connection.js';

// ── Row shape (matches the project_briefs table) ────────────────────────────

export interface BriefRow {
  id: string;
  title: string;
  content: string;
  tags: string | null; // JSON array
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// ── Repository interface ─────────────────────────────────────────────────────

export interface BriefRepository {
  getBrief(db: Database, id: string): BriefRow | undefined;
  setBrief(db: Database, brief: Omit<BriefRow, 'created_at' | 'updated_at'>): void;
  listBriefs(db: Database): BriefRow[];
  deleteBrief(db: Database, id: string): boolean;
}

// ── Implementation ───────────────────────────────────────────────────────────

export const briefRepository: BriefRepository = {
  getBrief(db: Database, id: string): BriefRow | undefined {
    return db.get<BriefRow>('SELECT * FROM project_briefs WHERE id = ?', [id]);
  },

  setBrief(db: Database, brief: Omit<BriefRow, 'created_at' | 'updated_at'>): void {
    db.run(
      `INSERT INTO project_briefs (
        id, title, content, tags, created_by
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title      = excluded.title,
        content    = excluded.content,
        tags       = excluded.tags,
        updated_at = datetime('now')`,
      [
        brief.id,
        brief.title,
        brief.content,
        brief.tags,
        brief.created_by,
      ],
    );
  },

  listBriefs(db: Database): BriefRow[] {
    return db.all<BriefRow>('SELECT * FROM project_briefs ORDER BY updated_at DESC');
  },

  deleteBrief(db: Database, id: string): boolean {
    const result = db.run('DELETE FROM project_briefs WHERE id = ?', [id]);
    return result.changes > 0;
  },
};
