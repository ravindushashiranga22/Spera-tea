import { orderTeaserMessage } from '@spera-tea/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { Role, TeaItem } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { type Agent, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

/** The tea shop's read receipt on an order (docs/order-seen.md). */

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);
let maker: Agent;
let otherMaker: Agent;
let makerId: string;
let plainTea: string;

beforeAll(async () => {
  await seedDatabase(silentLogger);
  const m = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
  makerId = m.id;
  maker = await signIn(app, m);
  otherMaker = await signIn(app, await createUser(deps, { roles: ['Tea Maker / Shop Operator'] }));
  plainTea = String((await TeaItem.findOne({ name: 'Plain Tea' }).lean())!._id);
});

async function employeeWithOrder() {
  const agent = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
  const res = await send(agent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity: 1 }] });
  expect(res.status).toBe(201);
  return { agent, id: res.body.id as string };
}

describe('POST /api/tea-requests/:id/seen', () => {
  it('starts unseen; the first tea maker to see it is recorded, and Seen always comes with Done', async () => {
    const { agent, id } = await employeeWithOrder();
    expect((await agent.get(`/api/tea-requests/${id}`)).body.seenAt).toBeNull();

    const res = await send(maker, 'post', `/api/tea-requests/${id}/seen`);
    expect(res.status).toBe(200);
    expect(res.body.seenAt).toEqual(expect.any(String));
    expect(res.body.seenBy).toMatchObject({ id: makerId });
    expect(res.body.status).toBe('ACCEPTED');

    const mine = await agent.get(`/api/tea-requests/${id}`);
    expect(mine.body).toMatchObject({ seenAt: res.body.seenAt, status: 'ACCEPTED' });
  });

  it('keeps the first sighting when it is seen again or by someone else', async () => {
    const { id } = await employeeWithOrder();
    const first = await send(maker, 'post', `/api/tea-requests/${id}/seen`);
    await new Promise((r) => setTimeout(r, 10));
    const again = await send(otherMaker, 'post', `/api/tea-requests/${id}/seen`);
    expect(again.status).toBe(200);
    expect(again.body.seenAt).toBe(first.body.seenAt);
    expect(again.body.seenBy).toMatchObject({ id: makerId });
  });

  it('is for the tea shop only, and unknown orders are 404', async () => {
    const { agent, id } = await employeeWithOrder();
    expect((await send(agent, 'post', `/api/tea-requests/${id}/seen`)).status).toBe(403);
    expect((await send(maker, 'post', '/api/tea-requests/65f0a1b2c3d4e5f6a7b8c9d0/seen')).status).toBe(404);
    expect((await agent.get(`/api/tea-requests/${id}`)).body.seenAt).toBeNull();
  });

  it('counts acting on an order as seeing it', async () => {
    const { agent, id } = await employeeWithOrder();
    const res = await send(otherMaker, 'patch', `/api/tea-requests/${id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    expect(res.status).toBe(200);
    expect(res.body.seenAt).toEqual(expect.any(String));
    expect(res.body.seenBy.id).not.toBe(makerId);
    expect((await agent.get(`/api/tea-requests/${id}`)).body.seenAt).toBe(res.body.seenAt);
  });

  it('does not mark an order the employee already cancelled', async () => {
    const { agent, id } = await employeeWithOrder();
    expect((await send(agent, 'patch', `/api/tea-requests/${id}/cancel`, {})).status).toBe(200);
    const res = await send(maker, 'post', `/api/tea-requests/${id}/seen`);
    expect(res.status).toBe(200);
    expect(res.body.seenAt).toBeNull();
  });
});

describe('POST /api/tea-requests/:id/seen with open (the requester sees "Done")', () => {
  it('accepts a waiting order for the tea maker who opened it, with history and a notification, once', async () => {
    const { agent, id } = await employeeWithOrder();
    const res = await send(maker, 'post', `/api/tea-requests/${id}/seen`, { open: true });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACCEPTED');
    expect(res.body.seenAt).toEqual(expect.any(String));
    expect(res.body.seenBy).toMatchObject({ id: makerId });
    expect(res.body.assignedTo).toMatchObject({ id: makerId });
    expect(res.body.statusHistory.at(-1)).toMatchObject({ from: 'PENDING', to: 'ACCEPTED' });

    // A second tap, or another tea maker opening it, changes nothing.
    const again = await send(otherMaker, 'post', `/api/tea-requests/${id}/seen`, { open: true });
    expect(again.status).toBe(200);
    expect(again.body.status).toBe('ACCEPTED');
    expect(again.body.seenAt).toBe(res.body.seenAt);
    expect(again.body.statusHistory).toHaveLength(res.body.statusHistory.length);

    const mine = await agent.get(`/api/tea-requests/${id}`);
    expect(mine.body).toMatchObject({ status: 'ACCEPTED', seenAt: res.body.seenAt, canCancel: false });
    const notes = await agent.get('/api/notifications');
    expect(notes.body.items.some((n: { requestId: string; status: string }) => n.requestId === id && n.status === 'ACCEPTED')).toBe(true);
  });

  it('then one tap delivers it, and the employee is told', async () => {
    const { agent, id } = await employeeWithOrder();
    await send(maker, 'post', `/api/tea-requests/${id}/seen`, { open: true });
    const res = await send(maker, 'patch', `/api/tea-requests/${id}/status`, { status: 'DELIVERED', expectedStatus: 'ACCEPTED' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DELIVERED');
    expect(res.body.completedAt).toEqual(expect.any(String));
    expect(res.body.statusHistory.map((h: { to: string }) => h.to)).toEqual(['PENDING', 'ACCEPTED', 'DELIVERED']);
    const notes = await agent.get('/api/notifications');
    expect(notes.body.items.some((n: { requestId: string; status: string }) => n.requestId === id && n.status === 'DELIVERED')).toBe(true);
  });

  it('an order accepted without a receipt (by an administrator) gets one when the tea shop sees it', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const { id } = await employeeWithOrder();
    await send(admin, 'patch', `/api/tea-requests/${id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    const seen = await send(maker, 'post', `/api/tea-requests/${id}/seen`);
    expect(seen.body).toMatchObject({ status: 'ACCEPTED', seenBy: { id: makerId } });
    expect(seen.body.statusHistory.filter((h: { to: string }) => h.to === 'ACCEPTED')).toHaveLength(1);
  });

  it('two tea makers opening at once: one accepts, neither gets an error', async () => {
    const { id } = await employeeWithOrder();
    const [a, b] = await Promise.all([
      send(maker, 'post', `/api/tea-requests/${id}/seen`, { open: true }),
      send(otherMaker, 'post', `/api/tea-requests/${id}/seen`, { open: true }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.status).toBe('ACCEPTED');
    expect(b.body.status).toBe('ACCEPTED');
    expect(b.body.statusHistory.filter((h: { to: string }) => h.to === 'ACCEPTED')).toHaveLength(1);
  });

  it('leaves orders that moved on, or were cancelled, as they are', async () => {
    const { id } = await employeeWithOrder();
    await send(maker, 'patch', `/api/tea-requests/${id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    await send(maker, 'patch', `/api/tea-requests/${id}/status`, { status: 'PREPARING', expectedStatus: 'ACCEPTED' });
    expect((await send(maker, 'post', `/api/tea-requests/${id}/seen`, { open: true })).body.status).toBe('PREPARING');

    const cancelled = await employeeWithOrder();
    await send(cancelled.agent, 'patch', `/api/tea-requests/${cancelled.id}/cancel`, {});
    const res = await send(maker, 'post', `/api/tea-requests/${cancelled.id}/seen`, { open: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED', seenAt: null });
  });

  it('someone who may see orders but not accept them leaves no receipt (never Seen next to Waiting)', async () => {
    const role = await Role.create({ name: 'Queue Viewer', permissionCodes: ['MANAGE_TEA_REQUESTS', 'VIEW_ALL_REQUESTS'] });
    const viewer = await signIn(app, await createUser(deps, { roles: [role.name] }));
    const { id } = await employeeWithOrder();
    const res = await send(viewer, 'post', `/api/tea-requests/${id}/seen`, { open: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'PENDING', seenAt: null });
  });

  it('with or without open (older pages send it), a waiting order seen by the tea shop is Done', async () => {
    const { id } = await employeeWithOrder();
    expect((await send(maker, 'post', `/api/tea-requests/${id}/seen`, {})).body.status).toBe('ACCEPTED');
  });

  it('rejects unknown fields', async () => {
    const { id } = await employeeWithOrder();
    expect((await send(maker, 'post', `/api/tea-requests/${id}/seen`, { status: 'DELIVERED' })).status).toBe(400);
  });
});

describe('an administrator looking at orders is not the tea shop', () => {
  it('admin views and opens change nothing for the employee; then the tea shop opening it does', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const { agent, id } = await employeeWithOrder();

    // Admin lists the queue, reads the order, has the card on screen and opens it from a notification.
    expect((await admin.get('/api/tea-requests?scope=all&status=PENDING')).status).toBe(200);
    expect((await admin.get(`/api/tea-requests/${id}`)).status).toBe(200);
    const shown = await send(admin, 'post', `/api/tea-requests/${id}/seen`);
    const opened = await send(admin, 'post', `/api/tea-requests/${id}/seen`, { open: true });
    expect([shown.status, opened.status]).toEqual([200, 200]);
    expect(opened.body).toMatchObject({ status: 'PENDING', seenAt: null });
    expect((await agent.get(`/api/tea-requests/${id}`)).body).toMatchObject({ status: 'PENDING', seenAt: null });

    // The tea shop taps the notification: Seen and Done.
    const shop = await send(maker, 'post', `/api/tea-requests/${id}/seen`, { open: true });
    expect(shop.body).toMatchObject({ status: 'ACCEPTED', seenBy: { id: makerId } });
    expect((await agent.get(`/api/tea-requests/${id}`)).body).toMatchObject({ status: 'ACCEPTED', seenAt: shop.body.seenAt });
  });

  it('an administrator who accepts on purpose changes the status, but leaves no Seen receipt', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const { id } = await employeeWithOrder();
    const res = await send(admin, 'patch', `/api/tea-requests/${id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ACCEPTED', seenAt: null });
  });
});

describe('phone teaser text', () => {
  it('names no person and no drink, in every language', () => {
    expect(orderTeaserMessage('en', { kind: 'new' })).toEqual({ title: 'New order arrived', body: 'Tap to view details.' });
    expect(orderTeaserMessage('si', { kind: 'new' })).toEqual({ title: 'නව ඇණවුමක් ලැබී ඇත', body: 'විස්තර බැලීමට ඔබන්න.' });
    expect(orderTeaserMessage('ta', { kind: 'new' })).toEqual({ title: 'புதிய ஆர்டர் வந்துள்ளது', body: 'விவரங்களைப் பார்க்கத் தட்டவும்.' });
  });

  it('gives the time of a timed or due order', () => {
    expect(orderTeaserMessage('en', { kind: 'new', time: '10:30' }).title).toBe('New order for 10:30');
    expect(orderTeaserMessage('en', { kind: 'due', time: '10:30' }).title).toBe('An order is due at 10:30');
    for (const lang of ['si', 'ta'] as const) expect(orderTeaserMessage(lang, { kind: 'due', time: '10:30' }).title).toContain('10:30');
  });
});
