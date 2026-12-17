import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { Department, TeaItem, TeaRequest } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { type Agent, ORIGIN, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

let admin: Agent;
let makerA: Agent;
let makerB: Agent;
let makerAId: string;
let makerBId: string;
let plainTea: string;

const employee = async () => {
  const u = await createUser(deps, { roles: ['Software Engineer'] });
  return { ...u, agent: await signIn(app, u) };
};

/** A fresh employee places one request; returns it with the employee. */
async function placed(quantity = 1) {
  const emp = await employee();
  const res = await send(emp.agent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity }] });
  expect(res.status).toBe(201);
  return { emp, req: res.body as { id: string; requestNo: number; status: string } };
}

const move = (agent: Agent, id: string, status: string, expectedStatus: string, reason?: string) =>
  send(agent, 'patch', `/api/tea-requests/${id}/status`, { status, expectedStatus, ...(reason ? { reason } : {}) });

beforeAll(async () => {
  await seedDatabase(silentLogger);
  admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
  const a = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
  const b = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
  makerAId = a.id;
  makerBId = b.id;
  makerA = await signIn(app, a);
  makerB = await signIn(app, b);
  plainTea = String((await TeaItem.findOne({ name: 'Plain Tea' }).lean())!._id);
});

describe('preparation workflow', () => {
  it('runs PENDING → ACCEPTED, which ends the order, and records the step', async () => {
    const { emp, req } = await placed();
    const accepted = await move(makerA, req.id, 'ACCEPTED', 'PENDING');
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ status: 'ACCEPTED', assignedTo: { id: makerAId } });
    expect(accepted.body.completedAt).toBeTruthy();

    const seen = await emp.agent.get(`/api/tea-requests/${req.id}`);
    expect(seen.body.status).toBe('ACCEPTED');
    expect(seen.body.canCancel).toBe(false);
    expect(seen.body.statusHistory.map((h: { from: string | null; to: string }) => `${h.from}>${h.to}`)).toEqual([
      'null>PENDING',
      'PENDING>ACCEPTED',
    ]);
    expect(seen.body.statusHistory[1].by.id).toBe(makerAId);
  });

  it('rejecting needs a reason, which the employee then sees', async () => {
    const { emp, req } = await placed();
    const noReason = await move(makerA, req.id, 'REJECTED', 'PENDING');
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.details).toEqual([expect.objectContaining({ path: 'reason' })]);
    const blank = await move(makerA, req.id, 'REJECTED', 'PENDING', '   ');
    expect(blank.status).toBe(400);

    const rejected = await move(makerA, req.id, 'REJECTED', 'PENDING', 'Out of milk');
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', reason: 'Out of milk' });
    const seen = await emp.agent.get(`/api/tea-requests/${req.id}`);
    expect(seen.body).toMatchObject({ status: 'REJECTED', reason: 'Out of milk' });
    expect(seen.body.statusHistory.at(-1)).toMatchObject({ to: 'REJECTED', reason: 'Out of milk' });
  });

  it.each([
    ['skip to READY', 'PENDING', 'READY'],
    ['skip to DELIVERED', 'PENDING', 'DELIVERED'],
    ['prepare before accepting', 'PENDING', 'PREPARING'],
  ])('refuses to %s (those steps no longer exist, so the request itself is invalid)', async (_n, from, to) => {
    const { req } = await placed();
    const res = await move(makerA, req.id, to, from);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect((await TeaRequest.findById(req.id).lean())!.status).toBe('PENDING');
  });

  it('cannot go backwards, reject an accepted request, or move it to the removed Preparing, Ready or Delivered steps', async () => {
    const { req } = await placed();
    await move(makerA, req.id, 'ACCEPTED', 'PENDING');
    expect((await move(makerA, req.id, 'REJECTED', 'ACCEPTED', 'too late')).body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await move(makerA, req.id, 'ACCEPTED', 'ACCEPTED')).status).toBe(409);
    for (const to of ['PREPARING', 'READY', 'DELIVERED']) {
      const res = await move(makerA, req.id, to, 'ACCEPTED');
      expect(res.status, to).toBe(400);
    }
    expect((await TeaRequest.findById(req.id).lean())!.status).toBe('ACCEPTED');
  });

  it('messages about an older Delivered order call it accepted, never delivered', async () => {
    const { emp, req } = await placed();
    await TeaRequest.updateOne({ _id: req.id }, { $set: { status: 'DELIVERED' } });
    const cancel = await send(emp.agent, 'patch', `/api/tea-requests/${req.id}/cancel`, {});
    expect(cancel.status).toBe(409);
    expect(cancel.body.error.message).toBe('This request is accepted and can no longer be cancelled.');
    const stale = await move(makerA, req.id, 'ACCEPTED', 'PENDING');
    expect(stale.body.error.message).toBe(`Request #${req.requestNo} is already accepted. The list has been refreshed.`);
  });

  it('cannot cancel through the tea shop endpoint', async () => {
    const { req } = await placed();
    expect((await move(makerA, req.id, 'CANCELLED', 'PENDING')).status).toBe(400);
  });

  it('a stale screen cannot change a request that moved on (STALE_STATE)', async () => {
    const { emp, req } = await placed();
    await send(emp.agent, 'patch', `/api/tea-requests/${req.id}/cancel`, {});
    const res = await move(makerA, req.id, 'ACCEPTED', 'PENDING');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('STALE_STATE');
    expect((await TeaRequest.findById(req.id).lean())!.status).toBe('CANCELLED');
  });

  it('when two tea makers accept at the same moment, exactly one wins', async () => {
    const { req } = await placed();
    const [a, b] = await Promise.all([move(makerA, req.id, 'ACCEPTED', 'PENDING'), move(makerB, req.id, 'ACCEPTED', 'PENDING')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winner = a.status === 200 ? makerAId : makerBId;
    const doc = (await TeaRequest.findById(req.id).lean())!;
    expect(String(doc.assignedTo)).toBe(winner);
    expect(doc.statusHistory.filter((h) => h.to === 'ACCEPTED')).toHaveLength(1);
  });

  it('once accepted, another tea maker cannot take it over; the history shows who accepted it', async () => {
    const { req } = await placed();
    await move(makerA, req.id, 'ACCEPTED', 'PENDING');
    expect((await move(makerB, req.id, 'ACCEPTED', 'PENDING')).status).toBe(409);
    const doc = await makerB.get(`/api/tea-requests/${req.id}`);
    expect(doc.body.assignedTo.id).toBe(makerAId);
    expect(doc.body.statusHistory.at(-1).by.id).toBe(makerAId);
    expect(doc.body.statusHistory.some((h: { by: { id: string } }) => h.by.id === makerBId)).toBe(false);
  });

  it('accepting frees the employee’s open-request slot', async () => {
    const { emp, req } = await placed(1);
    await send(emp.agent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity: 2 }] });
    const blocked = await send(emp.agent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity: 3 }] });
    expect(blocked.body.error.code).toBe('OPEN_REQUEST_LIMIT');
    expect((await move(makerA, req.id, 'ACCEPTED', 'PENDING')).status).toBe(200);
    expect((await send(emp.agent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity: 3 }] })).status).toBe(201);
  });
});

describe('who may run the queue', () => {
  it('employees cannot change request status, not even on their own request', async () => {
    const { emp, req } = await placed();
    const res = await move(emp.agent, req.id, 'ACCEPTED', 'PENDING');
    expect(res.status).toBe(403);
    expect((await TeaRequest.findById(req.id).lean())!.status).toBe('PENDING');
  });

  it('a dynamic role gets exactly the steps its permissions allow', async () => {
    const role = await send(admin, 'post', '/api/roles', {
      name: 'Tea Trainee',
      permissionCodes: ['MANAGE_TEA_REQUESTS', 'VIEW_ALL_REQUESTS', 'ACCEPT_TEA_REQUEST'],
    });
    expect(role.status).toBe(201);
    const trainee = await createUser(deps, { roles: ['Tea Trainee'] });
    const agent = await signIn(app, trainee);

    const r1 = await placed();
    expect((await move(agent, r1.req.id, 'REJECTED', 'PENDING', 'no')).status).toBe(403);
    expect((await move(agent, r1.req.id, 'ACCEPTED', 'PENDING')).status).toBe(200);

    // Granting the permission later works immediately, with no code change.
    await send(admin, 'put', `/api/roles/${role.body.id}/permissions`, {
      permissionCodes: ['MANAGE_TEA_REQUESTS', 'VIEW_ALL_REQUESTS', 'ACCEPT_TEA_REQUEST', 'REJECT_TEA_REQUEST'],
    });
    const r2 = await placed();
    expect((await move(agent, r2.req.id, 'REJECTED', 'PENDING', 'no milk today')).status).toBe(200);
  });

  it('step permissions alone are not enough without access to the queue', async () => {
    await send(admin, 'post', '/api/roles', { name: 'Accept Only', permissionCodes: ['ACCEPT_TEA_REQUEST'] });
    const agent = await signIn(app, await createUser(deps, { roles: ['Accept Only'] }));
    const { req } = await placed();
    expect((await move(agent, req.id, 'ACCEPTED', 'PENDING')).status).toBe(403);
  });

  it('requires a same-origin request', async () => {
    const { req } = await placed();
    const res = await makerA
      .patch(`/api/tea-requests/${req.id}/status`)
      .set('Origin', 'https://evil.example')
      .send({ status: 'ACCEPTED', expectedStatus: 'PENDING' });
    expect(res.status).toBe(403);
    expect(ORIGIN).not.toBe('https://evil.example');
  });

  it('unknown request ids give 404', async () => {
    expect((await move(makerA, '0123456789abcdef01234567', 'ACCEPTED', 'PENDING')).status).toBe(404);
  });
});

describe('queue views', () => {
  it('lists incoming requests oldest first with requester details, filtered by department and day', async () => {
    await TeaRequest.deleteMany({});
    const first = await placed();
    const second = await placed();
    const res = await makerA.get('/api/tea-requests?scope=all&status=PENDING&sort=createdAt');
    expect(res.status).toBe(200);
    expect(res.body.items.map((r: { id: string }) => r.id)).toEqual([first.req.id, second.req.id]);
    expect(res.body.items[0].requester).toMatchObject({ fullName: expect.any(String), employeeId: expect.any(String), department: { name: 'Engineering' } });

    const hr = String((await Department.findOne({ name: 'Human Resources' }).lean())!._id);
    expect((await makerA.get(`/api/tea-requests?scope=all&departmentId=${hr}`)).body.total).toBe(0);

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const today = await makerA.get(`/api/tea-requests?scope=all&from=${encodeURIComponent(start.toISOString())}`);
    expect(today.body.total).toBe(2);
    const tomorrow = new Date(start.getTime() + 86_400_000).toISOString();
    expect((await makerA.get(`/api/tea-requests?scope=all&from=${encodeURIComponent(tomorrow)}`)).body.total).toBe(0);
    expect((await makerA.get(`/api/tea-requests?scope=all&from=${encodeURIComponent(tomorrow)}&to=${encodeURIComponent(start.toISOString())}`)).status).toBe(400);
  });
});
