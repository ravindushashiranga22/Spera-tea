import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadDotEnvFile, loadEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';
import { createDeps } from './deps.js';
import { consoleLogger, createLogger } from './lib/logger.js';
import { attachRealtime } from './realtime/socket.js';
import { startDueReminderScheduler } from './services/dueReminders.js';
import { startHabitScheduler } from './services/habitScheduler.js';
import { configurePush, webPushTransport } from './services/push.js';

loadDotEnvFile();

let env;
try {
  env = loadEnv();
} catch (err) {
  consoleLogger.error('startup failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
}

const logger = createLogger(env.LOG_LEVEL);

// A crash must leave a trace in the central log before the container restarts the process.
process.on('unhandledRejection', (reason) => {
  logger.error('unhandled promise rejection', { error: reason instanceof Error ? reason.message : String(reason) });
});
process.on('uncaughtException', (err) => {
  logger.error('uncaught exception, exiting', { error: err.message, stack: err.stack });
  process.exit(1);
});
await connectDatabase(env, { logger });
const deps = createDeps(env, logger);
configurePush(webPushTransport(env), logger);
logger.info(env.VAPID_PUBLIC_KEY ? 'web push enabled' : 'web push disabled (no VAPID keys)');
const server = createServer(createApp(deps));
const realtime = attachRealtime(server, deps);
server.listen(env.PORT, () => logger.info('api listening', { port: env.PORT }));
const stopHabitScheduler = startHabitScheduler(logger);
const stopDueReminders = startDueReminderScheduler(logger);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('shutting down', { signal });
  stopHabitScheduler();
  stopDueReminders();
  await realtime.close(); // also closes the HTTP server
  await disconnectDatabase();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
