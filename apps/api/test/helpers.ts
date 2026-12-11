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
