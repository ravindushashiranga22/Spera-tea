import mongoose from 'mongoose';
import type { DbEnv } from '../config/env.js';
import type { Logger } from '../lib/logger.js';

export interface ConnectOptions {
  logger: Logger;
  /** Attempts before giving up on start-up (network blips, Atlas cold start). */
  maxAttempts?: number;
  /** Initial back-off in ms; doubles each attempt. */
  retryDelayMs?: number;
  serverSelectionTimeoutMS?: number;
}

let listenersAttached = false;
let closing = false;

function attachListeners(logger: Logger): void {
  if (listenersAttached) return;
  listenersAttached = true;
  const conn = mongoose.connection;
  // Messages deliberately omit the URI (it may contain credentials).
  conn.on('disconnected', () => (closing ? logger.info('mongodb connection closed') : logger.warn('mongodb disconnected')));
  conn.on('reconnected', () => logger.info('mongodb reconnected'));
  conn.on('error', (err: Error) => logger.error('mongodb connection error', { error: err.message }));
}

export async function connectDatabase(env: DbEnv, options: ConnectOptions): Promise<typeof mongoose> {
  const { logger, maxAttempts = 5, retryDelayMs = 1_000, serverSelectionTimeoutMS = 10_000 } = options;

  closing = false;
  mongoose.set('strictQuery', true);
  // Operations inside connection.transaction() automatically join the transaction's session.
  mongoose.set('transactionAsyncLocalStorage', true);
  attachListeners(logger);

  for (let attempt = 1; ; attempt++) {
    try {
      await mongoose.connect(env.MONGODB_URI, {
        dbName: env.MONGODB_DB_NAME,
        // Production indexes are created by `npm run db:migrate`, never implicitly at boot.
        autoIndex: env.NODE_ENV !== 'production',
        autoCreate: env.NODE_ENV !== 'production',
        serverSelectionTimeoutMS,
        maxPoolSize: 20,
        appName: 'spera-tea-api',
      });
      logger.info('mongodb connected', { db: env.MONGODB_DB_NAME, attempt });
      return mongoose;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempt >= maxAttempts) {
        logger.error('mongodb connection failed, giving up', { attempt, error: message });
        throw err;
      }
      const delay = retryDelayMs * 2 ** (attempt - 1);
      logger.warn('mongodb connection failed, retrying', { attempt, delayMs: delay, error: message });
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

export async function disconnectDatabase(): Promise<void> {
  closing = true;
  await mongoose.disconnect();
}

/** Transactions need a replica set or sharded cluster (Atlas, local compose, tests). */
export async function supportsTransactions(): Promise<boolean> {
  const db = mongoose.connection.db;
  if (!db) return false;
  const hello = await db.admin().command({ hello: 1 });
  return Boolean(hello.setName) || hello.msg === 'isdbgrid';
}
