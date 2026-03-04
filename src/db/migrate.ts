import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database, createDatabase } from './connection.js';
import { logger } from '../shared/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Default migrations directory (project root / migrations) */
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

/**
 * Ensure the _migrations tracking table exists.
 */
function ensureMigrationsTable(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      filename   TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

/**
 * Return the set of already-applied migration filenames.
 */
function getAppliedMigrations(db: Database): Set<string> {
  const rows = db.all<{ filename: string }>('SELECT filename FROM _migrations');
  return new Set(rows.map((r) => r.filename));
}

/**
 * Run all pending migrations from the given directory.
 * Migrations are SQL files sorted by filename (e.g. 001-base-schema.sql).
 * Each migration runs inside its own transaction.
 */
export function runMigrations(db: Database, migrationsDir: string = DEFAULT_MIGRATIONS_DIR): void {
  ensureMigrationsTable(db);

  const applied = getAppliedMigrations(db);

  // Read and sort migration files
  let files: string[];
  try {
    files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
  } catch {
    logger.warn({ migrationsDir }, 'Migrations directory not found; skipping');
    return;
  }

  for (const file of files) {
    if (applied.has(file)) {
      logger.debug({ file }, 'Migration already applied, skipping');
      continue;
    }

    const filePath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(filePath, 'utf-8');

    logger.info({ file }, 'Applying migration');

    db.transaction(() => {
      db.exec(sql);
      db.run('INSERT INTO _migrations (filename) VALUES (?)', [file]);
    });

    logger.info({ file }, 'Migration applied successfully');
  }
}

// ── CLI entry-point ──────────────────────────────────────────────────────────
// Run with: tsx src/db/migrate.ts
const isMainModule = process.argv[1] &&
  (process.argv[1] === __filename ||
   process.argv[1].endsWith('/src/db/migrate.ts'));

if (isMainModule) {
  const { loadConfig } = await import('../config/index.js');
  const config = loadConfig();
  const db = createDatabase(config);

  try {
    runMigrations(db);
    logger.info('All migrations complete');
  } finally {
    db.close();
  }
}
