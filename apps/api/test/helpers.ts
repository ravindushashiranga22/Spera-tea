import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, inject } from 'vitest';
import type { DbEnv } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connection.js';
import { silentLogger } from '../src/lib/logger.js';
import { allModels } from '../src/models/index.js';

/** Connects this test file to its own fresh database and creates all indexes. */
export function useTestDatabase(): void {
  beforeAll(async () => {
    const env: DbEnv = {
      NODE_ENV: 'test',
      MONGODB_URI: inject('mongoUri'),
      MONGODB_DB_NAME: `t_${randomBytes(6).toString('hex')}`,
    };
    const mongoose = await connectDatabase(env, { logger: silentLogger, maxAttempts: 1 });
    await mongoose.connection.dropDatabase();
    await Promise.all(allModels.map((m) => m.init()));
  });
  afterAll(async () => {
    await disconnectDatabase();
  });
}

export async function clearCollections(): Promise<void> {
  const { connection } = await import('mongoose');
  await Promise.all(Object.values(connection.collections).map((c) => c.deleteMany({})));
}

/**
 * A Monday ("YYYY-MM-DD") at least a week from the real today. Tests that fake the clock use it: a fixed date
 * would drift into the past, where MongoDB's TTL sweep (which uses the real clock) deletes the sessions signed in
 * under the fake one partway through a run.
 */
export function futureMonday(): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

/** `day` ("YYYY-MM-DD") moved by `n` days. */
export const plusDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
