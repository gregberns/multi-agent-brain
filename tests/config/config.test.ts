import { describe, it, expect } from 'vitest';
import { loadConfig } from '../../src/config/index.js';
import os from 'node:os';
import path from 'node:path';

describe('Config', () => {
  it('should load valid config from env vars', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost:5432/test_db',
      OPENROUTER_API_KEY: 'sk-test-key',
      OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
      OPENROUTER_EMBED_MODEL: 'google/gemini-embedding-001',
      OPENROUTER_LLM_MODEL: 'google/gemini-2.5-flash',
      CLAUDE_DIR: '~/.claude',
      PORT: '4100',
    });

    expect(config.databaseUrl).toBe('postgresql://localhost:5432/test_db');
    expect(config.openrouterApiKey).toBe('sk-test-key');
    expect(config.openrouterBaseUrl).toBe('https://openrouter.ai/api/v1');
    expect(config.embedModel).toBe('google/gemini-embedding-001');
    expect(config.llmModel).toBe('google/gemini-2.5-flash');
    expect(config.claudeDir).toBe(path.join(os.homedir(), '.claude'));
    expect(config.port).toBe(4100);
  });

  it('should use defaults for optional fields', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost:5432/test_db',
    });

    expect(config.databaseUrl).toBe('postgresql://localhost:5432/test_db');
    expect(config.openrouterApiKey).toBeUndefined();
    expect(config.openrouterBaseUrl).toBe('https://openrouter.ai/api/v1');
    expect(config.embedModel).toBe('google/gemini-embedding-001');
    expect(config.llmModel).toBe('google/gemini-2.5-flash');
    expect(config.claudeDir).toBe(path.join(os.homedir(), '.claude'));
    expect(config.port).toBe(4100);
  });

  it('should expand ~ in claudeDir', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost:5432/test_db',
      CLAUDE_DIR: '~/custom-claude',
    });

    expect(config.claudeDir).toBe(path.join(os.homedir(), 'custom-claude'));
    expect(config.claudeDir).not.toContain('~');
  });

  it('should accept absolute path for claudeDir without modification', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost:5432/test_db',
      CLAUDE_DIR: '/absolute/path/to/claude',
    });

    expect(config.claudeDir).toBe('/absolute/path/to/claude');
  });

  it('should coerce port to a number', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost:5432/test_db',
      PORT: '8080',
    });

    expect(config.port).toBe(8080);
    expect(typeof config.port).toBe('number');
  });

  it('should throw on missing DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow();
  });

  it('should throw on empty DATABASE_URL', () => {
    expect(() => loadConfig({ DATABASE_URL: '' })).toThrow();
  });

  it('should throw on invalid port', () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: 'postgresql://localhost:5432/test_db',
        PORT: '-1',
      })
    ).toThrow();
  });

  it('should treat empty OPENROUTER_API_KEY as undefined', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost:5432/test_db',
      OPENROUTER_API_KEY: '',
    });

    expect(config.openrouterApiKey).toBeUndefined();
  });
});
