import { z } from 'zod';
import dotenv from 'dotenv';
import os from 'node:os';
import path from 'node:path';

dotenv.config();

function expandHome(dir: string): string {
  if (dir.startsWith('~')) {
    return path.join(os.homedir(), dir.slice(1));
  }
  return dir;
}

const configSchema = z.object({
  databaseUrl: z.string().min(1, 'DATABASE_URL is required'),
  openrouterApiKey: z.string().optional(),
  openrouterBaseUrl: z.string().url().default('https://openrouter.ai/api/v1'),
  embedModel: z.string().default('google/gemini-embedding-001'),
  llmModel: z.string().default('google/gemini-2.5-flash'),
  claudeDir: z.string().default('~/.claude').transform(expandHome),
  port: z.coerce.number().int().positive().default(4100),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  return configSchema.parse({
    databaseUrl: env.DATABASE_URL,
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    openrouterBaseUrl: env.OPENROUTER_BASE_URL,
    embedModel: env.OPENROUTER_EMBED_MODEL,
    llmModel: env.OPENROUTER_LLM_MODEL,
    claudeDir: env.CLAUDE_DIR,
    port: env.PORT,
  });
}

let _config: Config | undefined;

export function getConfig(): Config {
  if (!_config) {
    _config = loadConfig();
  }
  return _config;
}

/** Lazy-loaded config singleton. Access fields directly. */
export const config = new Proxy({} as Config, {
  get(_target, prop, receiver) {
    return Reflect.get(getConfig(), prop, receiver);
  },
});
