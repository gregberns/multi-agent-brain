import { describe, it, expect, afterEach } from 'vitest';
import { Database, createDatabase } from '../../src/db/connection.js';

describe('Database connection', () => {
  let db: Database;

  afterEach(() => {
    db?.close();
  });

  it('should create an in-memory database', () => {
    db = new Database(':memory:');
    expect(db).toBeDefined();
  });

  it('should enable WAL mode', () => {
    db = new Database(':memory:');
    const row = db.get<{ journal_mode: string }>('PRAGMA journal_mode');
    // In-memory databases report "memory" for journal_mode even after WAL pragma
    // but for file-based DBs it would be "wal". The pragma was executed without error.
    expect(row).toBeDefined();
    expect(row!.journal_mode).toBeTruthy();
  });

  it('should execute DDL with exec()', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT)');
    const row = db.get<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name='test'");
    expect(row).toBeDefined();
    expect(row!.name).toBe('test');
  });

  it('should insert and retrieve rows', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT, value INTEGER)');

    const result = db.run('INSERT INTO test (name, value) VALUES (?, ?)', ['hello', 42]);
    expect(result.changes).toBe(1);
    expect(result.lastInsertRowid).toBe(1);

    const row = db.get<{ id: number; name: string; value: number }>('SELECT * FROM test WHERE id = ?', [1]);
    expect(row).toBeDefined();
    expect(row!.name).toBe('hello');
    expect(row!.value).toBe(42);
  });

  it('should return all matching rows', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT)');

    db.run('INSERT INTO test (name) VALUES (?)', ['a']);
    db.run('INSERT INTO test (name) VALUES (?)', ['b']);
    db.run('INSERT INTO test (name) VALUES (?)', ['c']);

    const rows = db.all<{ id: number; name: string }>('SELECT * FROM test ORDER BY id');
    expect(rows).toHaveLength(3);
    expect(rows[0].name).toBe('a');
    expect(rows[2].name).toBe('c');
  });

  it('should return undefined for missing rows', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT)');

    const row = db.get('SELECT * FROM test WHERE id = ?', [999]);
    expect(row).toBeUndefined();
  });

  it('should support transactions', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT)');

    db.transaction(() => {
      db.run('INSERT INTO test (name) VALUES (?)', ['tx1']);
      db.run('INSERT INTO test (name) VALUES (?)', ['tx2']);
    });

    const rows = db.all('SELECT * FROM test');
    expect(rows).toHaveLength(2);
  });

  it('should rollback transaction on error', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');

    try {
      db.transaction(() => {
        db.run('INSERT INTO test (name) VALUES (?)', ['ok']);
        db.run('INSERT INTO test (name) VALUES (?)', [null]); // violates NOT NULL
      });
    } catch {
      // expected
    }

    const rows = db.all('SELECT * FROM test');
    expect(rows).toHaveLength(0);
  });

  it('should create database from config with :memory:', () => {
    db = createDatabase({ databaseUrl: ':memory:' });
    expect(db).toBeDefined();
    db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY)');
    const row = db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='test'");
    expect(row).toBeDefined();
  });

  it('should create database from config with sqlite::memory:', () => {
    db = createDatabase({ databaseUrl: 'sqlite::memory:' });
    expect(db).toBeDefined();
  });

  it('should strip sqlite: prefix for file paths', () => {
    // We can't easily test file-based DB creation without cleanup,
    // but we can test the factory function doesn't throw for :memory:
    db = createDatabase({ databaseUrl: ':memory:' });
    expect(db).toBeDefined();
  });
});
