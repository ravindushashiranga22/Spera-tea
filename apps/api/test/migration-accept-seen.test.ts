import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { migrations } from '../src/db/migrations/index.js';
import { TeaRequest } from '../src/models/index.js';
import { useTestDatabase } from './helpers.js';

/** The approved one-time update: orders still Waiting but already seen by the tea shop become Accepted. */
useTestDatabase();

const script = migrations.find((m) => m.id === '2026-12-17-accept-seen-waiting-orders')!;

async function insert(fields: Record<string, unknown>) {
  const by = new Types.ObjectId();
  const at = new Date('2026-12-17T04:10:00Z');
  const { insertedId } = await TeaRequest.collection.insertOne({
    requestNo: Math.floor(Math.random() * 1e9),
    requestedBy: by,
    requester: { fullName: 'Dilu', employeeId: 'SU-1', departmentId: new Types.ObjectId(), departmentName: 'HR' },
    items: [{ teaItemId: new Types.ObjectId(), name: 'Milk Tea', quantity: 1 }],
    status: 'PENDING',
    statusHistory: [{ from: null, to: 'PENDING', by, at }],
    seenAt: null,
    createdAt: at,
    updatedAt: at,
    ...fields,
  });
  return insertedId;
}

describe('migration: accept orders seen while waiting', () => {
  it('accepts seen waiting orders as the tea maker who saw them, at that time, once; leaves everything else', async () => {
    const maker = new Types.ObjectId();
    const seenAt = new Date('2026-12-17T04:10:30Z');
    const seen = await insert({ seenAt, seenBy: maker });
    const unseen = await insert({});
    const cancelled = await insert({ status: 'CANCELLED', seenAt, seenBy: maker });

    await script.up(mongoose.connection);
    await script.up(mongoose.connection);

    const s = (await TeaRequest.collection.findOne({ _id: seen }))!;
    expect(s.status).toBe('ACCEPTED');
    expect(String(s.assignedTo)).toBe(String(maker));
    expect(s.completedAt).toEqual(seenAt);
    expect(s.statusHistory.map((h: { to: string }) => h.to)).toEqual(['PENDING', 'ACCEPTED']);
    expect(s.statusHistory[1]).toMatchObject({ from: 'PENDING', to: 'ACCEPTED', at: seenAt });
    expect(String(s.statusHistory[1].by)).toBe(String(maker));

    expect((await TeaRequest.collection.findOne({ _id: unseen }))!.status).toBe('PENDING');
    expect((await TeaRequest.collection.findOne({ _id: cancelled }))!.status).toBe('CANCELLED');
  });
});
