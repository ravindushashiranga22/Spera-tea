/**
 * Performance check: a year of activity for a 300-person office (≈60 000 requests), then the hot API
 * paths timed through the full HTTP stack, and the query plans checked for index use.
 * Budgets are generous on purpose (a shared CI machine); the printed numbers are the useful output.
 */
import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../../src/lib/logger.js';
import { Department, TeaItem, TeaRequest } from '../../src/models/index.js';
import { seedDatabase } from '../../src/seed/seed.js';
import { createUser, makeApp, makeDeps, signIn, type Agent } from '../api-helpers.js';
import { useTestDatabase } from '../helpers.js';

useTestDatabase();
const deps = makeDeps({ API_RATE_LIMIT_PER_MINUTE: '10000' });
const app = makeApp(deps);
let admin: Agent;
let maker: Agent;
let employee: Agent;
let employeeId: string;

const PEOPLE = 300;
const DAYS = 365;
const PER_PERSON_PER_DAY = 0.55; // ≈ 60 000 requests
const year = new Date('2026-01-01T00:00:00Z').getTime();

beforeAll(async () => {
  await seedDatabase(silentLogger);
  const a = await createUser(deps, { roles: ['Admin'] });
  admin = await signIn(app, a);
  maker = await signIn(app, await createUser(deps, { roles: ['Tea Maker / Shop Operator'] }));
  const e = await createUser(deps, { roles: ['Software Engineer'] });
  employeeId = e.id;
  employee = await signIn(app, e);

  const items = await TeaItem.find().lean();
  const depts = await Department.find().lean();
  const makerId = new Types.ObjectId();
  const people = Array.from({ length: PEOPLE }, (_, i) => ({
    id: i === 0 ? new Types.ObjectId(employeeId) : new Types.ObjectId(),
    dept: depts[i % depts.length]!,
  }));
  // Deterministic pseudo-random sequence so runs are comparable.
  let seed = 42;
  const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  let no = 1;
  let batch: Record<string, unknown>[] = [];
  const total = Math.round(PEOPLE * DAYS * PER_PERSON_PER_DAY);
  for (let n = 0; n < total; n++) {
    const p = people[Math.floor(rnd() * PEOPLE)]!;
    const created = new Date(year + Math.floor(rnd() * DAYS) * 86_400_000 + (8 + rnd() * 9) * 3_600_000);
    const item = items[Math.floor(rnd() * items.length)]!;
    const roll = rnd();
    const final = roll < 0.88 ? 'DELIVERED' : roll < 0.94 ? 'REJECTED' : 'CANCELLED';
    const t = (s: number) => new Date(created.getTime() + s * 1000);
    const history =
      final === 'DELIVERED'
        ? [
            { from: null, to: 'PENDING', by: p.id, at: created },
            { from: 'PENDING', to: 'ACCEPTED', by: makerId, at: t(60) },
            { from: 'ACCEPTED', to: 'PREPARING', by: makerId, at: t(120) },
            { from: 'PREPARING', to: 'READY', by: makerId, at: t(400) },
            { from: 'READY', to: 'DELIVERED', by: makerId, at: t(600) },
          ]
        : [
            { from: null, to: 'PENDING', by: p.id, at: created },
            { from: 'PENDING', to: final, by: final === 'REJECTED' ? makerId : p.id, at: t(90) },
          ];
    batch.push({
      requestNo: no++,
      requestedBy: p.id,
      requester: { fullName: `Person ${p.id}`, employeeId: `P-${no}`, departmentId: p.dept._id, departmentName: p.dept.name },
      items: [{ teaItemId: item._id, name: item.name, quantity: 1 + Math.floor(rnd() * 2) }],
      status: final,
      statusHistory: history,
      completedAt: history.at(-1)!.at,
      createdAt: created,
      updatedAt: history.at(-1)!.at,
      __v: 0,
    });
    if (batch.length === 5000) {
      await TeaRequest.collection.insertMany(batch);
      batch = [];
    }
  }
  if (batch.length) await TeaRequest.collection.insertMany(batch);
  // A live queue on top of the history.
  for (let i = 0; i < 40; i++) {
    const p = people[i]!;
    await TeaRequest.collection.insertOne({
      requestNo: no++,
      requestedBy: p.id,
      requester: { fullName: `Person ${p.id}`, employeeId: `Q-${i}`, departmentId: p.dept._id, departmentName: p.dept.name },
      items: [{ teaItemId: items[0]!._id, name: items[0]!.name, quantity: 1 }],
      status: 'PENDING',
      statusHistory: [{ from: null, to: 'PENDING', by: p.id, at: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
    });
  }
  console.log(`seeded ${await TeaRequest.estimatedDocumentCount()} requests`);
});

async function timed(agent: Agent, url: string, runs = 15) {
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    const res = await agent.get(url);
    ms.push(performance.now() - t);
    expect(res.status, url).toBe(200);
  }
  ms.sort((a, b) => a - b);
  return { p50: Math.round(ms[Math.floor(runs / 2)]!), p95: Math.round(ms[Math.ceil(runs * 0.95) - 1]!) };
}

describe('performance', () => {
  const results: Record<string, { p50: number; p95: number }> = {};

  it('keeps the everyday paths fast with a year of data', async () => {
    results['tea shop queue'] = await timed(maker, '/api/tea-requests?scope=all&status=PENDING,ACCEPTED,PREPARING&sort=createdAt&pageSize=50');
    results['my requests'] = await timed(employee, '/api/tea-requests?scope=mine&pageSize=20');
    results['all requests, page 1'] = await timed(admin, '/api/tea-requests?scope=all&pageSize=20');
    results['all requests, filtered'] = await timed(admin, '/api/tea-requests?scope=all&status=DELIVERED&from=2026-06-01T00:00:00Z&to=2026-06-30T23:59:59Z');
    results['notifications count'] = await timed(employee, '/api/notifications/unread-count');
    for (const [name, r] of Object.entries(results)) expect(r.p95, name).toBeLessThan(300);
  });

  it('answers year-long reports in reasonable time', async () => {
    const range = 'from=2026-01-01T00:00:00Z&to=2026-12-31T23:59:59Z';
    const reports: Record<string, { p50: number; p95: number }> = {
      'summary (year)': await timed(admin, `/api/reports/summary?${range}`, 5),
      'timeseries by day (year)': await timed(admin, `/api/reports/timeseries?granularity=day&${range}&tz=Asia/Colombo`, 5),
      'tea consumption (year)': await timed(admin, `/api/reports/items?${range}`, 5),
      'employees (year)': await timed(admin, `/api/reports/employees?${range}`, 5),
      'tea makers (year)': await timed(admin, `/api/reports/tea-makers?${range}`, 5),
    };
    Object.assign(results, reports);
    for (const [name, r] of Object.entries(reports)) expect(r.p95, name).toBeLessThan(3000);
    console.table(results);
  });

  it('serves list queries from indexes, not collection scans', async () => {
    const plan = async (filter: Record<string, unknown>, sort: Record<string, 1 | -1>) => {
      const explain = await TeaRequest.collection.find(filter).sort(sort).limit(20).explain('executionStats');
      const text = JSON.stringify(explain.queryPlanner.winningPlan);
      return { usesIndex: text.includes('IXSCAN'), scanned: explain.executionStats.totalDocsExamined as number };
    };
    const checks = {
      queue: await plan({ status: { $in: ['PENDING', 'ACCEPTED', 'PREPARING', 'READY'] } }, { createdAt: 1 }),
      mine: await plan({ requestedBy: new Types.ObjectId(employeeId) }, { createdAt: -1 }),
      all: await plan({}, { createdAt: -1 }),
      department: await plan({ 'requester.departmentId': (await Department.findOne().lean())!._id }, { createdAt: -1 }),
    };
    console.table(checks);
    for (const [name, c] of Object.entries(checks)) {
      expect(c.usesIndex, name).toBe(true);
      expect(c.scanned, name).toBeLessThan(500);
    }
  });
});
