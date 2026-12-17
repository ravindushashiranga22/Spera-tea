import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { AuditLog, Department, Setting, TeaItem, TeaRequest, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { bucketKeys, isoWeekKey } from '../src/services/reports.js';
import { createUser, makeApp, makeDeps, send, signIn, type Agent } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

let admin: Agent;
let employee: Agent;
let maker1: { id: string; name: string };
let maker2: { id: string; name: string };
let emp1: { id: string };
let emp2: { id: string };
let plain: { id: Types.ObjectId; name: string };
let milk: { id: Types.ObjectId; name: string };
let finance: Types.ObjectId;
let engineering: Types.ObjectId;

/** Fixture requests all fall in January 2026 (UTC), far from anything other tests create. */
const at = (iso: string) => new Date(iso);
const JAN = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T23:59:59.999Z' };
let nextNo = 5000;

async function insertRequest(opts: {
  by: string;
  dept: Types.ObjectId;
  deptName: string;
  name: string;
  items: { item: { id: Types.ObjectId; name: string }; quantity: number }[];
  createdAt: string;
  /** [status, actor userId, ISO time], after the creation entry. */
  steps?: [string, string, string][];
}) {
  const history = [{ from: null, to: 'PENDING', by: new Types.ObjectId(opts.by), at: at(opts.createdAt) }];
  let prev = 'PENDING';
  for (const [to, who, when] of opts.steps ?? []) {
    history.push({ from: prev as never, to, by: new Types.ObjectId(who), at: at(when) });
    prev = to;
  }
  // Raw insert so createdAt can be set to a fixed past time.
  await TeaRequest.collection.insertOne({
    requestNo: nextNo++,
    requestedBy: new Types.ObjectId(opts.by),
    requester: { fullName: opts.name, employeeId: `E-${nextNo}`, departmentId: opts.dept, departmentName: opts.deptName },
    items: opts.items.map((i) => ({ teaItemId: i.item.id, name: i.item.name, quantity: i.quantity })),
    status: prev,
    statusHistory: history,
    ...(['DELIVERED', 'REJECTED', 'CANCELLED'].includes(prev) ? { completedAt: at(history.at(-1)!.at.toISOString()) } : {}),
    createdAt: at(opts.createdAt),
    updatedAt: at(history.at(-1)!.at.toISOString()),
    __v: 0,
  });
}

beforeAll(async () => {
  await seedDatabase(silentLogger);
  const a = await createUser(deps, { roles: ['Admin'] });
  admin = await signIn(app, a);
  employee = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
  const m1 = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
  const m2 = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
  maker1 = { id: m1.id, name: (await User.findById(m1.id).lean())!.fullName };
  maker2 = { id: m2.id, name: (await User.findById(m2.id).lean())!.fullName };
  emp1 = await createUser(deps, { roles: ['Software Engineer'] });
  emp2 = await createUser(deps, { roles: ['Software Engineer'] });

  const p = (await TeaItem.findOne({ name: 'Plain Tea' }).lean())!;
  const m = (await TeaItem.findOne({ name: 'Milk Tea' }).lean())!;
  plain = { id: p._id, name: p.name };
  milk = { id: m._id, name: m.name };
  engineering = (await Department.findOne({ name: 'Engineering' }).lean())!._id;
  finance = (await Department.create({ name: 'Finance Reports Test' }))._id;

  const eng = { dept: engineering, deptName: 'Engineering' };
  const fin = { dept: finance, deptName: 'Finance Reports Test' };
  // emp1 (Engineering): delivered 2× Milk; delivered 1× Plain + 1× Milk; rejected 3× Plain.
  await insertRequest({
    by: emp1.id, ...eng, name: 'Emp One', items: [{ item: milk, quantity: 2 }], createdAt: '2026-01-05T08:00:00Z',
    steps: [['ACCEPTED', maker1.id, '2026-01-05T08:01:00Z'], ['PREPARING', maker1.id, '2026-01-05T08:02:00Z'], ['READY', maker1.id, '2026-01-05T08:06:00Z'], ['DELIVERED', maker2.id, '2026-01-05T08:10:00Z']],
  });
  await insertRequest({
    by: emp1.id, ...eng, name: 'Emp One', items: [{ item: plain, quantity: 1 }, { item: milk, quantity: 1 }], createdAt: '2026-01-05T20:00:00Z',
    steps: [['ACCEPTED', maker1.id, '2026-01-05T20:03:00Z'], ['PREPARING', maker1.id, '2026-01-05T20:04:00Z'], ['READY', maker1.id, '2026-01-05T20:13:00Z'], ['DELIVERED', maker1.id, '2026-01-05T20:15:00Z']],
  });
  await insertRequest({
    by: emp1.id, ...eng, name: 'Emp One', items: [{ item: plain, quantity: 3 }], createdAt: '2026-01-07T09:00:00Z',
    steps: [['REJECTED', maker2.id, '2026-01-07T09:05:00Z']],
  });
  // emp2 (Finance): cancelled 1× Milk; pending 2× Plain; accepted (in progress) 1× Milk.
  await insertRequest({ by: emp2.id, ...fin, name: 'Emp Two', items: [{ item: milk, quantity: 1 }], createdAt: '2026-01-07T10:00:00Z', steps: [['CANCELLED', emp2.id, '2026-01-07T10:01:00Z']] });
  await insertRequest({ by: emp2.id, ...fin, name: 'Emp Two', items: [{ item: plain, quantity: 2 }], createdAt: '2026-01-20T10:00:00Z' });
  await insertRequest({
    by: emp2.id, ...fin, name: 'Emp Two', items: [{ item: milk, quantity: 1 }], createdAt: '2026-01-31T23:30:00Z',
    steps: [['ACCEPTED', maker2.id, '2026-01-31T23:31:00Z']],
  });
  // Outside the range: must never be counted.
  await insertRequest({ by: emp1.id, ...eng, name: 'Emp One', items: [{ item: plain, quantity: 9 }], createdAt: '2025-12-31T23:59:59Z' });
});

const get = (agent: Agent, path: string, query: Record<string, string> = {}) =>
  agent.get(`/api${path}`).query(query);

describe('permissions', () => {
  it('reports and the audit log need their permissions; settings can be read by anyone signed in', async () => {
    for (const path of ['/reports/summary', '/reports/items', '/reports/employees', '/reports/tea-makers', '/audit-logs', '/audit-logs/actions']) {
      expect((await get(employee, path)).status, path).toBe(403);
    }
    expect((await get(employee, '/reports/timeseries', { granularity: 'day', ...JAN })).status).toBe(403);
    expect((await get(employee, '/settings')).status).toBe(200);
    expect((await send(employee, 'put', '/api/settings', { maxOpenRequestsPerUser: 9 })).status).toBe(403);
  });
});

describe('summary', () => {
  it('counts requests by status, cups and average times in the range', async () => {
    const res = await get(admin, '/reports/summary', JAN);
    expect(res.status).toBe(200);
    // Accepted is the end of an order, so the accepted one counts as served with the two older Delivered ones.
    expect(res.body.requests).toEqual({ total: 6, pending: 1, inProgress: 0, ready: 0, delivered: 3, rejected: 1, cancelled: 1 });
    expect(res.body.cupsDelivered).toBe(5);
    // Accept times: 60 s, 180 s, 60 s → 100 s. Delivery: 600 s, 900 s → 750 s.
    expect(res.body.avgSecondsToAccept).toBe(100);
    expect(res.body.avgSecondsToDeliver).toBe(750);
    expect(res.body.employees.total).toBe(await User.countDocuments());
    expect(res.body.employees.active).toBe(await User.countDocuments({ status: 'ACTIVE' }));
  });

  it('filters by department (employees and requests)', async () => {
    const res = await get(admin, '/reports/summary', { ...JAN, departmentId: String(finance) });
    expect(res.body.requests).toMatchObject({ total: 3, pending: 1, inProgress: 0, cancelled: 1, delivered: 1 });
    expect(res.body.employees).toEqual({ total: 0, active: 0 });
    expect(res.body.avgSecondsToDeliver).toBeNull();
  });

  it('rejects a reversed range', async () => {
    const res = await get(admin, '/reports/summary', { from: JAN.to, to: JAN.from });
    expect(res.status).toBe(400);
  });
});

describe('time series', () => {
  it('returns every day of the range, zero-filled', async () => {
    const res = await get(admin, '/reports/timeseries', { granularity: 'day', ...JAN });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(31);
    expect(res.body[0]).toEqual({ period: '2026-01-01', total: 0, delivered: 0, rejected: 0, cancelled: 0 });
    expect(res.body.find((p: { period: string }) => p.period === '2026-01-05')).toMatchObject({ total: 2, delivered: 2 });
    expect(res.body.find((p: { period: string }) => p.period === '2026-01-07')).toMatchObject({ total: 2, rejected: 1, cancelled: 1 });
    expect(res.body.reduce((n: number, p: { total: number }) => n + p.total, 0)).toBe(6);
  });

  it('groups by the given time zone (Colombo is UTC+5:30)', async () => {
    const res = await get(admin, '/reports/timeseries', {
      granularity: 'day', from: '2026-01-04T18:30:00.000Z', to: '2026-01-06T18:29:59.999Z', tz: 'Asia/Colombo',
    });
    // 20:00 UTC on 5 Jan is 01:30 on 6 Jan in Colombo.
    expect(res.body).toEqual([
      { period: '2026-01-05', total: 1, delivered: 1, rejected: 0, cancelled: 0 },
      { period: '2026-01-06', total: 1, delivered: 1, rejected: 0, cancelled: 0 },
    ]);
  });

  it('groups by ISO week and by month', async () => {
    const weeks = await get(admin, '/reports/timeseries', { granularity: 'week', ...JAN });
    expect(weeks.body.map((p: { period: string }) => p.period)).toEqual(['2026-W01', '2026-W02', '2026-W03', '2026-W04', '2026-W05']);
    expect(weeks.body.map((p: { total: number }) => p.total)).toEqual([0, 4, 0, 1, 1]);
    const months = await get(admin, '/reports/timeseries', { granularity: 'month', from: '2025-12-01T00:00:00Z', to: JAN.to });
    expect(months.body).toEqual([
      { period: '2025-12', total: 1, delivered: 0, rejected: 0, cancelled: 0 },
      { period: '2026-01', total: 6, delivered: 3, rejected: 1, cancelled: 1 },
    ]);
  });

  it('validates its input', async () => {
    expect((await get(admin, '/reports/timeseries', { granularity: 'day' })).status).toBe(400);
    expect((await get(admin, '/reports/timeseries', { granularity: 'hour', ...JAN })).status).toBe(400);
    expect((await get(admin, '/reports/timeseries', { granularity: 'day', ...JAN, tz: 'Mars/Olympus' })).status).toBe(400);
    const tooLong = await get(admin, '/reports/timeseries', { granularity: 'day', from: '2020-01-01T00:00:00Z', to: JAN.to });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.message).toContain('at most 400 days');
  });
});

describe('bucket labels', () => {
  it('match MongoDB ISO weeks across a year boundary', () => {
    expect(isoWeekKey(new Date(Date.UTC(2026, 11, 31)))).toBe('2026-W53');
    expect(isoWeekKey(new Date(Date.UTC(2027, 0, 3)))).toBe('2026-W53');
    expect(isoWeekKey(new Date(Date.UTC(2027, 0, 4)))).toBe('2027-W01');
    expect(bucketKeys('week', new Date('2026-12-28T00:00:00Z'), new Date('2027-01-12T00:00:00Z'), 'UTC')).toEqual(['2026-W53', '2027-W01', '2027-W02']);
    expect(bucketKeys('month', new Date('2026-11-15T00:00:00Z'), new Date('2027-02-01T00:00:00Z'), 'UTC')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
});

describe('breakdowns', () => {
  it('tea consumption counts ordered and served (accepted or delivered) cups, skipping cancelled and rejected requests', async () => {
    await TeaItem.updateOne({ _id: milk.id }, { $set: { name: 'Milk Tea (renamed)' } });
    try {
      const res = await get(admin, '/reports/items', JAN);
      expect(res.body).toEqual([
        { teaItemId: String(milk.id), name: 'Milk Tea (renamed)', requests: 3, cupsOrdered: 4, cupsDelivered: 4 },
        { teaItemId: String(plain.id), name: 'Plain Tea', requests: 2, cupsOrdered: 3, cupsDelivered: 1 },
      ]);
    } finally {
      await TeaItem.updateOne({ _id: milk.id }, { $set: { name: milk.name } });
    }
  });

  it('employee and department statistics', async () => {
    const res = await get(admin, '/reports/employees', JAN);
    expect(res.body.employees).toEqual([
      { userId: emp1.id, fullName: 'Emp One', employeeId: expect.any(String), departmentName: 'Engineering', requests: 3, delivered: 2, rejected: 1, cancelled: 0, cupsDelivered: 4 },
      { userId: emp2.id, fullName: 'Emp Two', employeeId: expect.any(String), departmentName: 'Finance Reports Test', requests: 3, delivered: 1, rejected: 0, cancelled: 1, cupsDelivered: 1 },
    ]);
    expect(res.body.departments).toEqual([
      { departmentId: String(engineering), name: 'Engineering', requests: 3, delivered: 2, cupsDelivered: 4 },
      { departmentId: String(finance), name: 'Finance Reports Test', requests: 3, delivered: 1, cupsDelivered: 1 },
    ]);
    const top1 = await get(admin, '/reports/employees', { ...JAN, limit: '1' });
    expect(top1.body.employees).toHaveLength(1);
    expect((await get(admin, '/reports/employees', { ...JAN, limit: '0' })).status).toBe(400);
  });

  it('tea maker performance credits each step to whoever took it', async () => {
    const res = await get(admin, '/reports/tea-makers', JAN);
    expect(res.body).toEqual([
      // maker1 accepted two and delivered one; prep (accept → ready) 300 s and 600 s.
      { userId: maker1.id, fullName: maker1.name, accepted: 2, rejected: 0, delivered: 1, avgSecondsToReady: 450 },
      { userId: maker2.id, fullName: maker2.name, accepted: 1, rejected: 1, delivered: 1, avgSecondsToReady: null },
    ]);
  });
});

describe('settings', () => {
  it('admins change settings; the change is audited and takes effect', async () => {
    const before = (await get(admin, '/settings')).body;
    expect(before).toMatchObject({ maxOpenRequestsPerUser: 2, notificationSoundDefault: true });

    const res = await send(admin, 'put', '/api/settings', { maxOpenRequestsPerUser: 1, requestCutoffMessage: 'Tea service ends at 4 pm.' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ maxOpenRequestsPerUser: 1, requestCutoffMessage: 'Tea service ends at 4 pm.' });
    expect((await get(employee, '/settings')).body.requestCutoffMessage).toBe('Tea service ends at 4 pm.');

    const entry = await AuditLog.findOne({ action: 'SETTINGS_UPDATED' }).sort({ createdAt: -1 }).lean();
    expect(entry?.changes).toEqual({
      maxOpenRequestsPerUser: { from: 2, to: 1 },
      requestCutoffMessage: { from: null, to: 'Tea service ends at 4 pm.' },
    });

    // The new limit applies to the next request.
    const shopper = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
    const order = (quantity: number) => send(shopper, 'post', '/api/tea-requests', { items: [{ teaItemId: String(plain.id), quantity }] });
    expect((await order(1)).status).toBe(201);
    expect((await order(2)).body.error.code).toBe('OPEN_REQUEST_LIMIT');

    // An emptied text field clears the message.
    const cleared = await send(admin, 'put', '/api/settings', { requestCutoffMessage: '', maxOpenRequestsPerUser: 2 });
    expect(cleared.body.requestCutoffMessage).toBeUndefined();
    expect((await Setting.findById('global').lean())!.requestCutoffMessage).toBeUndefined();
  });

  it('rejects invalid values and unknown fields', async () => {
    expect((await send(admin, 'put', '/api/settings', { maxOpenRequestsPerUser: 0 })).status).toBe(400);
    expect((await send(admin, 'put', '/api/settings', { maxOpenRequestsPerUser: 2.5 })).status).toBe(400);
    expect((await send(admin, 'put', '/api/settings', {})).status).toBe(400);
    expect((await send(admin, 'put', '/api/settings', { passwordPepper: 'x' })).status).toBe(400);
  });
});

describe('audit log', () => {
  it('lists actions newest first with actor names, filters, and never contains secrets', async () => {
    const created = await send(admin, 'post', '/api/employees', {
      email: 'audited.person@example.com', fullName: 'Audited Person', employeeId: 'AUD-1', departmentId: String(engineering), roleIds: [],
    });
    expect(created.status).toBe(201);
    await send(admin, 'post', `/api/employees/${created.body.employee.id}/reset-password`);

    const all = await get(admin, '/audit-logs', { pageSize: '100' });
    expect(all.status).toBe(200);
    const times = all.body.items.map((i: { createdAt: string }) => i.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    const text = JSON.stringify(all.body);
    expect(text).not.toContain(created.body.temporaryPassword);
    expect(text).not.toMatch(/passwordHash|tokenHash|\$argon2/);

    const filtered = await get(admin, '/audit-logs', { action: 'EMPLOYEE_CREATED' });
    expect(filtered.body.items.length).toBeGreaterThan(0);
    expect(filtered.body.items.every((i: { action: string }) => i.action === 'EMPLOYEE_CREATED')).toBe(true);
    expect(filtered.body.items[0].actor.fullName).toMatch(/^Test User/);

    expect((await get(admin, '/audit-logs/actions')).body).toEqual(expect.arrayContaining(['EMPLOYEE_CREATED', 'SETTINGS_UPDATED']));
    expect((await get(admin, '/audit-logs', { action: 'drop table' })).status).toBe(400);
  });
});
