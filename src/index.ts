import { config } from './config/index.js';
import { logger } from './shared/logger.js';
import { createDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { IngestionProcessor } from './ingestion/processor.js';
import { createServer } from './server.js';

async function main() {
  logger.info('Multi-Agent Brain starting...');

  // 1. Create database and run migrations
  const db = createDatabase(config);
  runMigrations(db);
  logger.info('Database initialized');

  // 2. Start ingestion processor (file watcher + parser)
  const processor = new IngestionProcessor({
    db,
    claudeDir: config.claudeDir,
  });
  await processor.start();
  logger.info({ claudeDir: config.claudeDir }, 'Ingestion processor started');

  // 3. Start HTTP server (Fastify + MCP)
  const server = await createServer(db, { logger: false }); // use our own pino logger
  await server.listen({ port: config.port, host: '0.0.0.0' });
  logger.info({ port: config.port }, 'Server listening');
  logger.info({ mcp: `http://localhost:${config.port}/mcp` }, 'MCP endpoint available');
  logger.info({ dashboard: `http://localhost:${config.port}/` }, 'Dashboard available');

  // 4. Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down...');
    await processor.stop();
    await server.close();
    db.close();
    logger.info('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
