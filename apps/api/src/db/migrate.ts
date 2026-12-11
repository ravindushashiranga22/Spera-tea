import mongoose from 'mongoose';
import type { Logger } from '../lib/logger.js';
import { Migration, allModels } from '../models/index.js';
import { migrations as defaultMigrations, type MigrationScript } from './migrations/index.js';

export interface MigrateResult {
  indexedModels: string[];
  applied: string[];
  skipped: string[];
}

/**
 * 1. Creates collections and missing indexes for every model (`createIndexes` never drops indexes,
 *    unlike `syncIndexes`, so manually added production indexes are safe).
 * 2. Applies pending migration scripts in order and records each one.
 */
export async function runMigrations(
  logger: Logger,
  scripts: readonly MigrationScript[] = defaultMigrations,
): Promise<MigrateResult> {
  const indexedModels: string[] = [];
  for (const model of allModels) {
    await model.createCollection();
    await model.createIndexes();
    indexedModels.push(model.modelName);
  }

  const done = new Set((await Migration.find({}, { _id: 1 }).lean()).map((m) => m._id));
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const script of scripts) {
    if (done.has(script.id)) {
      skipped.push(script.id);
      continue;
    }
    logger.info('applying migration', { id: script.id, description: script.description });
    await script.up(mongoose.connection);
    await Migration.create({ _id: script.id, appliedAt: new Date() });
    applied.push(script.id);
  }
  logger.info('migrations complete', { indexedModels: indexedModels.length, applied, skipped: skipped.length });
  return { indexedModels, applied, skipped };
}
