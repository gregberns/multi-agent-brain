import BetterSqlite3 from 'better-sqlite3';
import type { Config } from '../config/index.js';
import { logger } from '../shared/logger.js';

/**
 * Result of a write operation (INSERT, UPDATE, DELETE).
 */
export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

/**
 * Thin wrapper around better-sqlite3 providing a repository-friendly API.
 * Designed so the interface can later be implemented by a Postgres driver.
 */
export class Database {
  private db: BetterSqlite3.Database;

  constructor(filePath: string) {
    this.db = new BetterSqlite3(filePath);
    // Enable WAL mode for better concurrent read/write performance
    this.db.pragma('journal_mode = WAL');
    // Enable foreign keys
    this.db.pragma('foreign_keys = ON');
    logger.debug({ filePath }, 'Database connection opened');
  }

  /** Execute raw SQL (e.g. multi-statement DDL). */
  exec(sql: string): void {
    this.db.exec(sql);
  }

  /** Run a single write statement. Returns { changes, lastInsertRowid }. */
  run(sql: string, params: unknown[] = []): RunResult {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...params);
    return {
      changes: result.changes,
      lastInsertRowid: result.lastInsertRowid,
    };
  }

  /** Return the first matching row, or undefined. */
  get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  /** Return all matching rows. */
  all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  /** Run a function inside a transaction (auto commit / rollback). */
  transaction<T>(fn: () => T): T {
    const wrapped = this.db.transaction(fn);
    return wrapped();
  }

  /** Close the database connection. */
  close(): void {
    this.db.close();
    logger.debug('Database connection closed');
  }
}

/**
 * Factory: create a Database instance from application Config.
 * If databaseUrl is `:memory:` or `sqlite::memory:`, uses an in-memory DB.
 * Otherwise treats databaseUrl as a file path (or strips a `sqlite:` prefix).
 */
export function createDatabase(config: Pick<Config, 'databaseUrl'>): Database {
  let filePath = config.databaseUrl;

  if (filePath === ':memory:' || filePath === 'sqlite::memory:') {
    filePath = ':memory:';
  } else if (filePath.startsWith('sqlite:')) {
    filePath = filePath.slice('sqlite:'.length);
  }

  return new Database(filePath);
}
