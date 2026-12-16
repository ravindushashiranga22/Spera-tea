import { orderTeaserMessage } from '@spera-tea/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { TeaItem } from '../src/models/index.js';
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
  it('starts unseen, and the first tea maker to see it is recorded for the employee to see', async () => {
    const { agent, id } = await employeeWithOrder();
    expect((await agent.get(`/api/tea-requests/${id}`)).body.seenAt).toBeNull();

    const res = await send(maker, 'post', `/api/tea-requests/${id}/seen`);
    expect(res.status).toBe(200);
    expect(res.body.seenAt).toEqual(expect.any(String));
    expect(res.body.seenBy).toMatchObject({ id: makerId });
    expect(res.body.status).toBe('PENDING');

    const mine = await agent.get(`/api/tea-requests/${id}`);
    expect(mine.body.seenAt).toBe(res.body.seenAt);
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
