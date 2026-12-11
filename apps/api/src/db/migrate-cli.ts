import { loadDbEnv, loadDotEnvFile } from '../config/env.js';
import { consoleLogger } from '../lib/logger.js';
import { connectDatabase, disconnectDatabase } from './connection.js';
import { runMigrations } from './migrate.js';

const logger = consoleLogger;

loadDotEnvFile();

try {
  const env = loadDbEnv();
  await connectDatabase(env, { logger });
  await runMigrations(logger);
  await disconnectDatabase();
} catch (err) {
  logger.error('migration failed', { error: err instanceof Error ? err.message : String(err) });
  await disconnectDatabase().catch(() => {});
  process.exitCode = 1;
}
