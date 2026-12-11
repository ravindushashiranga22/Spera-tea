import mongoose from 'mongoose';
import { PERMISSION_CODES } from '@spera-tea/shared';
import { describe, expect, it } from 'vitest';
import { supportsTransactions } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { silentLogger } from '../src/lib/logger.js';
import { Counter, Department, Migration, Permission, Role, Setting, TeaItem, nextSequence } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { SEED_ROLES } from '../src/seed/data.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();

describe('migrations', () => {
  it('creates indexes and applies each script exactly once', async () => {
    const calls: string[] = [];
    const scripts = [{ id: '0001-test', description: 'test', up: async () => void calls.push('0001') }];
    const first = await runMigrations(silentLogger, scripts);
    expect(first.applied).toEqual(['0001-test']);
    expect(first.indexedModels).toContain('TeaRequest');
    const second = await runMigrations(silentLogger, scripts);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(['0001-test']);
    expect(calls).toEqual(['0001']);
    expect(await Migration.countDocuments()).toBe(1);
  });
});

describe('seedDatabase', () => {
  it('seeds the catalog, nine roles, departments, menu, settings and counter', async () => {
    const s = await seedDatabase(silentLogger);
    expect(s.permissions.inserted).toBe(PERMISSION_CODES.length);
    expect(s.roles.inserted).toBe(9);
    expect(await Role.countDocuments()).toBe(9);
    expect(await Department.countDocuments()).toBeGreaterThan(0);
    expect(await TeaItem.countDocuments({ isActive: true })).toBe(5);
    expect(await Setting.findById('global').lean()).toMatchObject({ maxOpenRequestsPerUser: 2 });
    expect(await Counter.findById('teaRequest').lean()).toMatchObject({ seq: 1000 });
  });

  it('gives Admin every permission and the tea maker only queue permissions', async () => {
    const admin = await Role.findOne({ name: 'Admin' }).lean();
    expect([...admin!.permissionCodes].sort()).toEqual([...PERMISSION_CODES].sort());
    const teaMaker = await Role.findOne({ name: 'Tea Maker / Shop Operator' }).lean();
    expect(teaMaker!.permissionCodes).toContain('ACCEPT_TEA_REQUEST');
    expect(teaMaker!.permissionCodes).not.toContain('MANAGE_ROLES');
    expect(teaMaker!.permissionCodes).not.toContain('CREATE_TEA_REQUEST');
  });

  it('is idempotent and never overwrites administrator changes', async () => {
    await Role.updateOne({ name: 'QA Engineer' }, { $set: { permissionCodes: ['VIEW_OWN_REQUESTS'], description: 'edited' } });
    await Permission.updateOne({ code: 'VIEW_REPORTS' }, { $set: { description: 'Edited by admin' } });
    await TeaItem.updateOne({ name: 'Green Tea' }, { $set: { isAvailable: false } });
    await nextSequence('teaRequest');

    const again = await seedDatabase(silentLogger);
    expect(again.roles).toEqual({ inserted: 0, existing: SEED_ROLES.length });
    expect(again.permissions.inserted).toBe(0);
    expect(again.settings).toBe('existing');

    expect(await Role.countDocuments()).toBe(9);
    expect((await Role.findOne({ name: 'QA Engineer' }).lean())!.permissionCodes).toEqual(['VIEW_OWN_REQUESTS']);
    expect((await Permission.findOne({ code: 'VIEW_REPORTS' }).lean())!.description).toBe('Edited by admin');
    expect((await TeaItem.findOne({ name: 'Green Tea' }).lean())!.isAvailable).toBe(false);
    expect((await Counter.findById('teaRequest').lean())!.seq).toBe(1001);
  });

  it('matches existing roles case-insensitively instead of duplicating them', async () => {
    await Role.updateOne({ name: 'Graphic Designer' }, { $set: { name: 'graphic designer' } });
    await seedDatabase(silentLogger);
    expect(await Role.countDocuments()).toBe(9);
  });

  it('reports database permission codes that are not in the catalog', async () => {
    await Permission.create({ code: 'LEGACY_THING', group: 'ADMINISTRATION', description: 'old' });
    const s = await seedDatabase(silentLogger);
    expect(s.permissions.unknownInDatabase).toEqual(['LEGACY_THING']);
  });
});

describe('transactions', () => {
  it('are available on the test replica set and roll back on abort', async () => {
    expect(await supportsTransactions()).toBe(true);
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      await Department.create([{ name: 'Rolled Back' }], { session });
      await session.abortTransaction();
    } finally {
      await session.endSession();
    }
    expect(await Department.countDocuments({ name: 'Rolled Back' })).toBe(0);
  });
});
