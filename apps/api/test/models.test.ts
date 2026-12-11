import { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { Department, Role, TeaItem, TeaRequest, User, nextSequence } from '../src/models/index.js';
import { clearCollections, useTestDatabase } from './helpers.js';

useTestDatabase();
beforeEach(clearCollections);

const oid = () => new Types.ObjectId();

const userInput = (overrides: Record<string, unknown> = {}) => ({
  employeeId: 'E-001',
  fullName: 'Asha Perera',
  email: 'Asha@Example.com',
  passwordHash: '$argon2id$placeholder',
  departmentId: oid(),
  ...overrides,
});

const requestInput = (overrides: Record<string, unknown> = {}) => ({
  requestNo: 1001,
  requestedBy: oid(),
  requester: { fullName: 'Asha', employeeId: 'E-001', departmentId: oid(), departmentName: 'Engineering' },
  items: [{ teaItemId: oid(), name: 'Milk Tea', quantity: 2 }],
  statusHistory: [{ from: null, to: 'PENDING', by: oid(), at: new Date() }],
  ...overrides,
});

describe('User model', () => {
  it('normalises email and applies defaults', async () => {
    const u = await User.create(userInput());
    expect(u.email).toBe('asha@example.com');
    expect(u.status).toBe('ACTIVE');
    expect(u.mustChangePassword).toBe(true);
    expect(u.roleIds).toEqual([]);
  });

  it('enforces unique email (case-insensitive via lowercasing) and employeeId', async () => {
    await User.create(userInput());
    await expect(User.create(userInput({ employeeId: 'E-002', email: 'ASHA@example.com' }))).rejects.toMatchObject({ code: 11000 });
    await expect(User.create(userInput({ email: 'other@example.com' }))).rejects.toMatchObject({ code: 11000 });
  });

  it('never returns the password hash by default or in JSON', async () => {
    const created = await User.create(userInput());
    expect(JSON.stringify(created.toJSON())).not.toContain('argon2');
    const loaded = await User.findById(created._id);
    expect(loaded?.get('passwordHash')).toBeUndefined();
    const json = loaded!.toJSON() as Record<string, unknown>;
    expect(json.id).toBe(String(created._id));
    expect(json._id).toBeUndefined();
    expect(json.__v).toBeUndefined();
  });

  it('rejects duplicate roles, unknown status and malformed fields', async () => {
    const r = oid();
    await expect(User.create(userInput({ roleIds: [r, r] }))).rejects.toThrow(/Duplicate role/);
    await expect(User.create(userInput({ status: 'SUPERUSER' }))).rejects.toThrow();
    await expect(User.create(userInput({ email: 'not-an-email' }))).rejects.toThrow();
    await expect(User.create(userInput({ employeeId: 'E 001;' }))).rejects.toThrow();
  });
});

describe('Role model', () => {
  it('accepts catalog permission codes only, without duplicates', async () => {
    await expect(Role.create({ name: 'Ok', permissionCodes: ['CREATE_TEA_REQUEST'] })).resolves.toBeTruthy();
    await expect(Role.create({ name: 'Bad', permissionCodes: ['DO_ANYTHING'] })).rejects.toThrow(/Unknown permission/);
    await expect(Role.create({ name: 'Dup', permissionCodes: ['VIEW_REPORTS', 'VIEW_REPORTS'] })).rejects.toThrow(/Duplicate/);
  });

  it('role and department names are unique case-insensitively', async () => {
    await Role.create({ name: 'QA Engineer' });
    await expect(Role.create({ name: 'qa engineer' })).rejects.toMatchObject({ code: 11000 });
    await Department.create({ name: 'Engineering' });
    await expect(Department.create({ name: 'ENGINEERING' })).rejects.toMatchObject({ code: 11000 });
  });
});

describe('TeaItem model', () => {
  it('rejects script URLs and bad quantities', async () => {
    await expect(TeaItem.create({ name: 'A', imageUrl: 'javascript:alert(1)' })).rejects.toThrow();
    await expect(TeaItem.create({ name: 'B', maxQuantityPerRequest: 0 })).rejects.toThrow();
    await expect(TeaItem.create({ name: 'C', maxQuantityPerRequest: 2.5 })).rejects.toThrow();
    const ok = await TeaItem.create({ name: 'D', imageUrl: '/images/menu/d.png' });
    expect(ok.isActive && ok.isAvailable).toBe(true);
  });
});

describe('TeaRequest model', () => {
  it('creates a pending request', async () => {
    const r = await TeaRequest.create(requestInput());
    expect(r.status).toBe('PENDING');
  });

  it.each([
    ['no items', { items: [] }],
    ['six items', { items: Array.from({ length: 6 }, () => ({ teaItemId: oid(), name: 'X', quantity: 1 })) }],
    ['duplicate item', (() => { const id = oid(); return { items: [{ teaItemId: id, name: 'X', quantity: 1 }, { teaItemId: id, name: 'X', quantity: 1 }] }; })()],
    ['zero quantity', { items: [{ teaItemId: oid(), name: 'X', quantity: 0 }] }],
    ['fractional quantity', { items: [{ teaItemId: oid(), name: 'X', quantity: 1.5 }] }],
    ['unknown status', { status: 'EATEN' }],
    ['rejection without reason', { status: 'REJECTED' }],
    ['instructions too long', { instructions: 'x'.repeat(301) }],
  ])('rejects %s', async (_name, overrides) => {
    await expect(TeaRequest.create(requestInput(overrides))).rejects.toThrow();
  });

  it('accepts a rejection with a reason', async () => {
    await expect(TeaRequest.create(requestInput({ status: 'REJECTED', reason: 'Out of milk' }))).resolves.toBeTruthy();
  });

  it('enforces unique request numbers', async () => {
    await TeaRequest.create(requestInput());
    await expect(TeaRequest.create(requestInput())).rejects.toMatchObject({ code: 11000 });
  });

  it('has the indexes the queue, history and reports rely on', async () => {
    const keys = (await TeaRequest.collection.indexes()).map((i) => JSON.stringify(i.key));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify({ requestNo: 1 }),
        JSON.stringify({ requestedBy: 1, createdAt: -1 }),
        JSON.stringify({ status: 1, createdAt: 1 }),
        JSON.stringify({ assignedTo: 1, status: 1 }),
        JSON.stringify({ 'requester.departmentId': 1, createdAt: -1 }),
      ]),
    );
  });

  it('an atomic conditional update lets only one of two concurrent tea makers accept', async () => {
    const r = await TeaRequest.create(requestInput());
    const accept = (by: Types.ObjectId) =>
      TeaRequest.findOneAndUpdate(
        { _id: r._id, status: 'PENDING' },
        {
          $set: { status: 'ACCEPTED', assignedTo: by },
          $push: { statusHistory: { from: 'PENDING', to: 'ACCEPTED', by, at: new Date() } },
        },
        { returnDocument: 'after' },
      );
    const results = await Promise.all([accept(oid()), accept(oid())]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const final = await TeaRequest.findById(r._id).lean();
    expect(final?.statusHistory).toHaveLength(2);
  });
});

describe('nextSequence', () => {
  it('returns unique values under concurrency', async () => {
    const values = await Promise.all(Array.from({ length: 25 }, () => nextSequence('test')));
    expect(new Set(values).size).toBe(25);
    expect(Math.max(...values)).toBe(25);
  });
});
