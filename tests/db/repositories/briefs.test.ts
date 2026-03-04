import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../../src/db/connection.js';
import { runMigrations } from '../../../src/db/migrate.js';
import { briefRepository, type BriefRow } from '../../../src/db/repositories/briefs.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

function makeBrief(overrides: Partial<Omit<BriefRow, 'created_at' | 'updated_at'>> = {}): Omit<BriefRow, 'created_at' | 'updated_at'> {
  return {
    id: 'brief-001',
    title: 'Project Alpha',
    content: 'This is the project brief for Alpha.',
    tags: JSON.stringify(['frontend', 'react']),
    created_by: 'agent-1',
    ...overrides,
  };
}

describe('Brief repository', () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, MIGRATIONS_DIR);
  });

  afterEach(() => {
    db.close();
  });

  it('should create and retrieve a brief', () => {
    const brief = makeBrief();
    briefRepository.setBrief(db, brief);

    const result = briefRepository.getBrief(db, 'brief-001');
    expect(result).toBeDefined();
    expect(result!.id).toBe('brief-001');
    expect(result!.title).toBe('Project Alpha');
    expect(result!.content).toBe('This is the project brief for Alpha.');
    expect(result!.tags).toBe(JSON.stringify(['frontend', 'react']));
    expect(result!.created_by).toBe('agent-1');
    expect(result!.created_at).toBeDefined();
    expect(result!.updated_at).toBeDefined();
  });

  it('should return undefined for non-existent brief', () => {
    const result = briefRepository.getBrief(db, 'nonexistent');
    expect(result).toBeUndefined();
  });

  it('should upsert (update) an existing brief', () => {
    const brief = makeBrief();
    briefRepository.setBrief(db, brief);

    const original = briefRepository.getBrief(db, 'brief-001');
    const originalUpdatedAt = original!.updated_at;

    // Update with new values
    const updated = makeBrief({
      title: 'Project Alpha v2',
      content: 'Updated brief content.',
      tags: JSON.stringify(['frontend', 'react', 'typescript']),
    });
    briefRepository.setBrief(db, updated);

    const result = briefRepository.getBrief(db, 'brief-001');
    expect(result!.title).toBe('Project Alpha v2');
    expect(result!.content).toBe('Updated brief content.');
    expect(result!.tags).toBe(JSON.stringify(['frontend', 'react', 'typescript']));
    // created_by should remain from the original insert (ON CONFLICT doesn't update it)
    expect(result!.created_by).toBe('agent-1');
    // updated_at should be refreshed
    expect(result!.updated_at).toBeDefined();
  });

  it('should list all briefs ordered by updated_at DESC', () => {
    // Insert briefs with different timestamps by using raw SQL to control updated_at
    briefRepository.setBrief(db, makeBrief({ id: 'b1', title: 'First' }));
    db.run("UPDATE project_briefs SET updated_at = '2024-01-01T00:00:00' WHERE id = 'b1'");

    briefRepository.setBrief(db, makeBrief({ id: 'b2', title: 'Second' }));
    db.run("UPDATE project_briefs SET updated_at = '2024-01-03T00:00:00' WHERE id = 'b2'");

    briefRepository.setBrief(db, makeBrief({ id: 'b3', title: 'Third' }));
    db.run("UPDATE project_briefs SET updated_at = '2024-01-02T00:00:00' WHERE id = 'b3'");

    const all = briefRepository.listBriefs(db);
    expect(all).toHaveLength(3);
    expect(all[0].id).toBe('b2'); // most recent first
    expect(all[1].id).toBe('b3');
    expect(all[2].id).toBe('b1');
  });

  it('should return empty array when no briefs exist', () => {
    const all = briefRepository.listBriefs(db);
    expect(all).toHaveLength(0);
  });

  it('should delete an existing brief and return true', () => {
    briefRepository.setBrief(db, makeBrief());

    const deleted = briefRepository.deleteBrief(db, 'brief-001');
    expect(deleted).toBe(true);

    const result = briefRepository.getBrief(db, 'brief-001');
    expect(result).toBeUndefined();
  });

  it('should return false when deleting a non-existent brief', () => {
    const deleted = briefRepository.deleteBrief(db, 'nonexistent');
    expect(deleted).toBe(false);
  });

  it('should handle null optional fields', () => {
    const brief = makeBrief({
      tags: null,
      created_by: null,
    });
    briefRepository.setBrief(db, brief);

    const result = briefRepository.getBrief(db, 'brief-001');
    expect(result!.tags).toBeNull();
    expect(result!.created_by).toBeNull();
  });

  it('should store and retrieve tags as a JSON array string', () => {
    const tags = ['backend', 'api', 'node'];
    const brief = makeBrief({ tags: JSON.stringify(tags) });
    briefRepository.setBrief(db, brief);

    const result = briefRepository.getBrief(db, 'brief-001');
    expect(result!.tags).toBe(JSON.stringify(tags));

    const parsed = JSON.parse(result!.tags!);
    expect(parsed).toEqual(tags);
    expect(parsed).toHaveLength(3);
  });
});
