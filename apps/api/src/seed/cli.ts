import { loadDbEnv, loadDotEnvFile } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { consoleLogger } from '../lib/logger.js';
import { seedDatabase } from './seed.js';

const logger = consoleLogger;

loadDotEnvFile();

try {
  const env = loadDbEnv();
  await connectDatabase(env, { logger });
  await seedDatabase(logger);
  await disconnectDatabase();
} catch (err) {
  logger.error('seed failed', { error: err instanceof Error ? err.message : String(err) });
  await disconnectDatabase().catch(() => {});
  process.exitCode = 1;
}
