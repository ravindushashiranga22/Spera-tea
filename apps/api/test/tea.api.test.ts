import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { AuditLog, GLOBAL_SETTINGS_ID, Setting, TeaItem, TeaRequest } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { type Agent, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

let admin: Agent;
let teaMaker: Agent;
const item: Record<string, string> = {};

const employee = async () => {
  const u = await createUser(deps, { roles: ['Software Engineer'] });
  return { ...u, agent: await signIn(app, u) };
};
const order = (agent: Agent, items: { teaItemId: string; quantity: number }[], extra: Record<string, unknown> = {}) =>
  send(agent, 'post', '/api/tea-requests', { items, ...extra });

beforeAll(async () => {
  await seedDatabase(silentLogger);
  admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
  teaMaker = await signIn(app, await createUser(deps, { roles: ['Tea Maker / Shop Operator'] }));
  for (const t of await TeaItem.find().lean()) item[t.name] = String(t._id);
  expect(Object.keys(item)).toEqual(expect.arrayContaining(['Plain Tea', 'Milk Tea']));
});

describe('tea menu', () => {
  it('shows employees the active menu in order, hiding inactive items even if they ask', async () => {
    await TeaItem.create({ name: 'Retired Brew', isActive: false });
    const { agent } = await employee();
    const res = await agent.get('/api/tea-items?includeInactive=true');
    expect(res.status).toBe(200);
    const names = res.body.map((i: { name: string }) => i.name);
    expect(names).not.toContain('Retired Brew');
    expect(names).toContain('Plain Tea');
    const orders = res.body.map((i: { sortOrder: number }) => i.sortOrder);
    expect([...orders].sort((a, b) => a - b)).toEqual(orders);
    expect((await admin.get('/api/tea-items?includeInactive=true')).body.map((i: { name: string }) => i.name)).toContain('Retired Brew');
  });

  it('only MANAGE_TEA_MENU can add or edit items', async () => {
    const { agent } = await employee();
    expect((await send(agent, 'post', '/api/tea-items', { name: 'Hacked Tea' })).status).toBe(403);
    expect((await send(agent, 'put', `/api/tea-items/${item['Plain Tea']}`, { isAvailable: false })).status).toBe(403);
    expect((await send(teaMaker, 'post', '/api/tea-items', { name: 'Hacked Tea' })).status).toBe(403);
  });

  it('admins add and edit items; names are unique; unsafe image URLs are rejected; changes are audited', async () => {
    const created = await send(admin, 'post', '/api/tea-items', { name: 'Ginger Tea', maxQuantityPerRequest: 3, sortOrder: 50 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Ginger Tea', isActive: true, isAvailable: true, maxQuantityPerRequest: 3 });
    expect((await send(admin, 'post', '/api/tea-items', { name: 'ginger tea' })).status).toBe(409);
    expect((await send(admin, 'post', '/api/tea-items', { name: 'X', imageUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await send(admin, 'post', '/api/tea-items', { name: 'X', maxQuantityPerRequest: 0 })).status).toBe(400);
    const edited = await send(admin, 'put', `/api/tea-items/${created.body.id}`, { isAvailable: false });
    expect(edited.status).toBe(200);
    expect(edited.body.isAvailable).toBe(false);
    expect(await AuditLog.countDocuments({ targetId: created.body.id })).toBe(2);
  });
});

describe('placing a tea request', () => {
  it('creates a pending request with snapshots and a first history entry', async () => {
    const { agent, id } = await employee();
    const res = await order(agent, [{ teaItemId: item['Milk Tea']!, quantity: 2 }], { instructions: 'Less sugar' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'PENDING',
      instructions: 'Less sugar',
      items: [{ teaItemId: item['Milk Tea'], name: 'Milk Tea', quantity: 2 }],
      requester: { id, department: { name: 'Engineering' } },
      canCancel: true,
    });
    expect(res.body.requestNo).toBeGreaterThan(1000);
    expect(res.body.statusHistory).toEqual([
      expect.objectContaining({ from: null, to: 'PENDING', by: expect.objectContaining({ id }) }),
    ]);
  });

  it('gives every request a unique, increasing number', async () => {
    const a = await employee();
    const b = await employee();
    const r1 = await order(a.agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    const r2 = await order(b.agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    expect(r2.body.requestNo).toBeGreaterThan(r1.body.requestNo);
  });

  it.each([
    ['no items', { items: [] }],
    ['zero quantity', { items: [{ teaItemId: 'PLAIN', quantity: 0 }] }],
    ['negative quantity', { items: [{ teaItemId: 'PLAIN', quantity: -1 }] }],
    ['fractional quantity', { items: [{ teaItemId: 'PLAIN', quantity: 1.5 }] }],
    ['quantity as text', { items: [{ teaItemId: 'PLAIN', quantity: '2' }] }],
    ['quantity above the global maximum', { items: [{ teaItemId: 'PLAIN', quantity: 21 }] }],
    ['the same item twice', { items: [{ teaItemId: 'PLAIN', quantity: 1 }, { teaItemId: 'PLAIN', quantity: 1 }] }],
    ['a malformed item id', { items: [{ teaItemId: 'abc', quantity: 1 }] }],
    ['instructions too long', { items: [{ teaItemId: 'PLAIN', quantity: 1 }], instructions: 'x'.repeat(301) }],
    ['a client-chosen status', { items: [{ teaItemId: 'PLAIN', quantity: 1 }], status: 'DELIVERED' }],
    ['a client-chosen requester', { items: [{ teaItemId: 'PLAIN', quantity: 1 }], requestedBy: '0123456789abcdef01234567' }],
    ['a NoSQL operator', { items: [{ teaItemId: { $ne: null }, quantity: 1 }] }],
  ])('rejects %s with 400', async (_name, body) => {
    const { agent } = await employee();
    const payload = JSON.parse(JSON.stringify(body).replaceAll('"PLAIN"', JSON.stringify(item['Plain Tea'])));
    const res = await send(agent, 'post', '/api/tea-requests', payload);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await TeaRequest.countDocuments({ requestedBy: (await agent.get('/api/auth/me')).body.id })).toBe(0);
  });

  it('enforces the per-item quantity limit set on the menu', async () => {
    const limited = await TeaItem.create({ name: 'Espresso Shot', maxQuantityPerRequest: 2 });
    const { agent } = await employee();
    const res = await order(agent, [{ teaItemId: String(limited._id), quantity: 3 }]);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([expect.objectContaining({ path: 'items.0.quantity' })]);
    expect((await order(agent, [{ teaItemId: String(limited._id), quantity: 2 }])).status).toBe(201);
  });

  it('refuses unavailable, inactive and unknown items with ITEM_UNAVAILABLE', async () => {
    const off = await TeaItem.create({ name: 'Sold Out Chai', isAvailable: false });
    const gone = await TeaItem.create({ name: 'Old Mocha', isActive: false });
    const { agent } = await employee();
    for (const id of [String(off._id), String(gone._id), '0123456789abcdef01234567']) {
      const res = await order(agent, [{ teaItemId: id, quantity: 1 }]);
      expect(res.status, id).toBe(409);
      expect(res.body.error.code).toBe('ITEM_UNAVAILABLE');
    }
  });

  it('blocks an accidental duplicate, but allows a different order', async () => {
    const { agent } = await employee();
    const items = [{ teaItemId: item['Plain Tea']!, quantity: 1 }];
    expect((await order(agent, items)).status).toBe(201);
    const dup = await order(agent, items);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_REQUEST');
    expect((await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 2 }])).status).toBe(201);
  });

  it('enforces the open-request limit from settings; cancelling frees a slot', async () => {
    expect((await Setting.findById(GLOBAL_SETTINGS_ID).lean())?.maxOpenRequestsPerUser).toBe(2);
    const { agent } = await employee();
    const first = await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    expect((await order(agent, [{ teaItemId: item['Milk Tea']!, quantity: 1 }])).status).toBe(201);
    const third = await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 3 }]);
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('OPEN_REQUEST_LIMIT');
    expect((await send(agent, 'patch', `/api/tea-requests/${first.body.id}/cancel`, {})).status).toBe(200);
    expect((await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 3 }])).status).toBe(201);
  });

  it('keeps the open-request limit under concurrent submissions', async () => {
    const { agent, id } = await employee();
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((q) => order(agent, [{ teaItemId: item['Plain Tea']!, quantity: q }])),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409, 409, 409]);
    expect(await TeaRequest.countDocuments({ requestedBy: id })).toBe(2);
  });

  it('keeps the ordered item name even after the menu item is renamed', async () => {
    const renamed = await TeaItem.create({ name: 'Lemon Tea' });
    const { agent } = await employee();
    const res = await order(agent, [{ teaItemId: String(renamed._id), quantity: 1 }]);
    await TeaItem.updateOne({ _id: renamed._id }, { name: 'Lemon Ginger Tea' });
    expect((await agent.get(`/api/tea-requests/${res.body.id}`)).body.items[0].name).toBe('Lemon Tea');
  });

  it('requires CREATE_TEA_REQUEST and a same-origin request', async () => {
    const res = await order(teaMaker, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    expect(res.status).toBe(403);
    const { agent } = await employee();
    const crossSite = await agent
      .post('/api/tea-requests')
      .set('Origin', 'https://evil.example')
      .send({ items: [{ teaItemId: item['Plain Tea'], quantity: 1 }] });
    expect(crossSite.status).toBe(403);
  });
});

describe('request history and privacy', () => {
  it('lists only your own requests, newest first, with filters and pagination', async () => {
    const me = await employee();
    const other = await employee();
    const mine1 = await order(me.agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    const mine2 = await order(me.agent, [{ teaItemId: item['Milk Tea']!, quantity: 1 }]);
    await order(other.agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    await send(me.agent, 'patch', `/api/tea-requests/${mine1.body.id}/cancel`, {});

    const all = await me.agent.get('/api/tea-requests');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    expect(all.body.items.map((r: { id: string }) => r.id)).toEqual([mine2.body.id, mine1.body.id]);

    const pending = await me.agent.get('/api/tea-requests?status=PENDING');
    expect(pending.body.items.map((r: { id: string }) => r.id)).toEqual([mine2.body.id]);

    const paged = await me.agent.get('/api/tea-requests?pageSize=1&page=2');
    expect(paged.body).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(paged.body.items[0].id).toBe(mine1.body.id);

    const byNumber = await me.agent.get(`/api/tea-requests?search=%23${mine2.body.requestNo}`);
    expect(byNumber.body.items.map((r: { id: string }) => r.id)).toEqual([mine2.body.id]);
  });

  it('employees cannot list everyone or filter by other people', async () => {
    const { agent } = await employee();
    expect((await agent.get('/api/tea-requests?scope=all')).status).toBe(403);
    expect((await agent.get(`/api/tea-requests?requestedBy=0123456789abcdef01234567`)).status).toBe(400);
  });

  it("an employee cannot read another employee's request; the tea shop can", async () => {
    const owner = await employee();
    const snoop = await employee();
    const r = await order(owner.agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    expect((await owner.agent.get(`/api/tea-requests/${r.body.id}`)).status).toBe(200);
    const res = await snoop.agent.get(`/api/tea-requests/${r.body.id}`);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain(owner.id);
    const shop = await teaMaker.get(`/api/tea-requests/${r.body.id}`);
    expect(shop.status).toBe(200);
    expect(shop.body.canCancel).toBe(false);
    expect((await teaMaker.get('/api/tea-requests?scope=all')).status).toBe(200);
  });
});

describe('cancelling', () => {
  it('cancels your own pending request with an optional reason, recorded in the history', async () => {
    const { agent, id } = await employee();
    const r = await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    const res = await send(agent, 'patch', `/api/tea-requests/${r.body.id}/cancel`, { reason: 'In a meeting' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED', reason: 'In a meeting', canCancel: false });
    expect(res.body.completedAt).toBeTruthy();
    expect(res.body.statusHistory[1]).toMatchObject({ from: 'PENDING', to: 'CANCELLED', reason: 'In a meeting', by: { id } });

    const again = await send(agent, 'patch', `/api/tea-requests/${r.body.id}/cancel`, {});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('cannot cancel once the tea shop has accepted the request', async () => {
    const { agent } = await employee();
    const r = await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    await TeaRequest.updateOne({ _id: r.body.id }, { status: 'ACCEPTED' });
    const res = await send(agent, 'patch', `/api/tea-requests/${r.body.id}/cancel`, {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await TeaRequest.findById(r.body.id).lean())!.status).toBe('ACCEPTED');
  });

  it("nobody can cancel someone else's request", async () => {
    const owner = await employee();
    const other = await employee();
    const r = await order(owner.agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    expect((await send(other.agent, 'patch', `/api/tea-requests/${r.body.id}/cancel`, {})).status).toBe(404);
    expect((await send(teaMaker, 'patch', `/api/tea-requests/${r.body.id}/cancel`, {})).status).toBe(403);
    expect((await TeaRequest.findById(r.body.id).lean())!.status).toBe('PENDING');
  });

  it('a request moved by the tea shop at the same moment is not overwritten', async () => {
    const { agent } = await employee();
    const r = await order(agent, [{ teaItemId: item['Plain Tea']!, quantity: 1 }]);
    // Simulate the race: the cancel reads PENDING, then the tea shop accepts before the cancel writes.
    const realFind = TeaRequest.findOneAndUpdate.bind(TeaRequest);
    let raced = false;
    (TeaRequest as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = (...args: Parameters<typeof realFind>) => {
      if (!raced) {
        raced = true;
        return {
          lean: async () => {
            await TeaRequest.updateOne({ _id: r.body.id }, { status: 'ACCEPTED' });
            return realFind(...args).lean();
          },
        };
      }
      return realFind(...args);
    };
    try {
      const res = await send(agent, 'patch', `/api/tea-requests/${r.body.id}/cancel`, {});
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('STALE_STATE');
    } finally {
      (TeaRequest as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = realFind;
    }
    expect((await TeaRequest.findById(r.body.id).lean())!.status).toBe('ACCEPTED');
  });
});
