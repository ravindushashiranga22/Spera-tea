import { DEFAULT_SETTINGS, PERMISSION_CATALOG, PERMISSION_CODES } from '@spera-tea/shared';
import type { Model } from 'mongoose';
import type { Logger } from '../lib/logger.js';
import {
  CASE_INSENSITIVE,
  Counter,
  Department,
  GLOBAL_SETTINGS_ID,
  Permission,
  Role,
  Setting,
  TeaItem,
} from '../models/index.js';
import {
  SEED_DEPARTMENTS,
  SEED_ROLES,
  SEED_TEA_ITEMS,
  TEA_REQUEST_COUNTER,
  TEA_REQUEST_COUNTER_START,
} from './data.js';

export interface SeedSummary {
  permissions: { inserted: number; existing: number; unknownInDatabase: string[] };
  roles: { inserted: number; existing: number };
  departments: { inserted: number; existing: number };
  teaItems: { inserted: number; existing: number };
  settings: 'inserted' | 'existing';
}

/**
 * Inserts documents that are missing, matched case-insensitively by name. Existing documents are left
 * untouched so administrators' edits survive re-seeding.
 */
async function insertMissingByName<T extends { name: string }>(
  model: Model<any>,
  docs: readonly T[],
  extra: Record<string, unknown> = {},
): Promise<{ inserted: number; existing: number }> {
  let inserted = 0;
  for (const doc of docs) {
    const res = await model.updateOne(
      { name: doc.name },
      { $setOnInsert: { ...doc, ...extra } },
      { upsert: true, collation: CASE_INSENSITIVE, runValidators: true },
    );
    if (res.upsertedCount === 1) inserted++;
  }
  return { inserted, existing: docs.length - inserted };
}

/** Idempotent reference-data seed. Safe to run on every deployment. Creates no users (Phase 2). */
export async function seedDatabase(logger: Logger): Promise<SeedSummary> {
  // Permissions: catalog is the source of truth for code + group; descriptions are admin-editable.
  let permInserted = 0;
  for (const p of PERMISSION_CATALOG) {
    const res = await Permission.updateOne(
      { code: p.code },
      { $set: { group: p.group }, $setOnInsert: { code: p.code, description: p.description } },
      { upsert: true, runValidators: true },
    );
    if (res.upsertedCount === 1) permInserted++;
  }
  const unknownInDatabase = (await Permission.find({ code: { $nin: PERMISSION_CODES } }, { code: 1 }).lean()).map(
    (p) => p.code,
  );
  if (unknownInDatabase.length > 0) {
    // Not deleted automatically; they grant nothing because no code checks them.
    logger.warn('permissions in database that are not in the catalog', { codes: unknownInDatabase });
  }

  const roles = await insertMissingByName(Role, SEED_ROLES, { isActive: true, isSystem: true });
  const departments = await insertMissingByName(Department, SEED_DEPARTMENTS, { isActive: true });
  const teaItems = await insertMissingByName(TeaItem, SEED_TEA_ITEMS, {
    isActive: true,
    isAvailable: true,
    maxQuantityPerRequest: 5,
  });

  const settingsRes = await Setting.updateOne(
    { _id: GLOBAL_SETTINGS_ID },
    {
      $setOnInsert: {
        maxOpenRequestsPerUser: DEFAULT_SETTINGS.maxOpenRequestsPerUser,
        notificationSoundDefault: DEFAULT_SETTINGS.notificationSoundDefault,
      },
    },
    { upsert: true, runValidators: true },
  );

  await Counter.updateOne(
    { _id: TEA_REQUEST_COUNTER },
    { $setOnInsert: { seq: TEA_REQUEST_COUNTER_START } },
    { upsert: true },
  );

  const summary: SeedSummary = {
    permissions: { inserted: permInserted, existing: PERMISSION_CATALOG.length - permInserted, unknownInDatabase },
    roles,
    departments,
    teaItems,
    settings: settingsRes.upsertedCount === 1 ? 'inserted' : 'existing',
  };
  logger.info('seed complete', { summary });
  return summary;
}
