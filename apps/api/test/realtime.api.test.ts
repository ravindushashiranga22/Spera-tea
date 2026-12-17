import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { REALTIME_EVENTS, SOCKET_PATH, type NotificationEvent, type TeaRequestEvent } from '@spera-tea/shared';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { Notification, Role, Session, TeaItem, User } from '../src/models/index.js';
import { MAX_SOCKETS_PER_USER, attachRealtime } from '../src/realtime/socket.js';
import { seedDatabase } from '../src/seed/seed.js';
import { ORIGIN, createUser, makeApp, makeDeps } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);
let server: Server;
let rt: ReturnType<typeof attachRealtime>;
let url: string;
let plainTea: string;
const open: Socket[] = [];

beforeAll(async () => {
  await seedDatabase(silentLogger);
  plainTea = String((await TeaItem.findOne({ name: 'Plain Tea' }).lean())!._id);
  server = createServer(app);
  rt = attachRealtime(server, deps);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});
afterAll(async () => {
  await rt.close();
});

/** Signs in and returns the session cookie plus small REST helpers bound to it. */
async function login(roles: string[], extra: { mustChangePassword?: boolean } = {}) {
  const u = await createUser(deps, { roles, ...extra });
  const res = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
  expect(res.status).toBe(200);
  const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
  const get = (path: string) => request(app).get(`/api${path}`).set('Cookie', cookie);
  const send = (method: 'post' | 'patch' | 'put', path: string, body: unknown = {}) =>
    request(app)[method](`/api${path}`).set('Cookie', cookie).set('Origin', ORIGIN).send(body as object);
  return { id: u.id, cookie, get, send };
}

function socketFor(cookie: string | undefined, origin = ORIGIN): Socket {
  const s = connect(url, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    extraHeaders: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
  });
  open.push(s);
  return s;
}

const connected = (s: Socket) =>
  new Promise<void>((resolve, reject) => {
    s.once('connect', () => resolve());
    s.once('connect_error', (e) => reject(e));
  });
const refused = (s: Socket) =>
  new Promise<string>((resolve, reject) => {
    s.once('connect', () => reject(new Error('unexpectedly connected')));
    s.once('connect_error', (e) => resolve(e.message));
  });

/** Collects every event of the given names received by a socket. */
function record(s: Socket, ...events: string[]) {
  const got: { event: string; payload: unknown }[] = [];
  for (const e of events) s.on(e, (payload: unknown) => got.push({ event: e, payload }));
  return got;
}
const settle = () => new Promise((r) => setTimeout(r, 150));
async function until(check: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting for event');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const order = (who: Awaited<ReturnType<typeof login>>, quantity = 1) =>
  who.send('post', '/tea-requests', { items: [{ teaItemId: plainTea, quantity }] });

describe('socket authentication', () => {
  it('refuses connections without a valid session', async () => {
    expect(await refused(socketFor(undefined))).toBe('UNAUTHENTICATED');
    expect(await refused(socketFor('tea_sid=forged-token-value-that-is-not-real-aaaaaaaa'))).toBe('UNAUTHENTICATED');
  });

  it('refuses a session that still has to change its temporary password', async () => {
    const u = await login(['Software Engineer'], { mustChangePassword: true });
    expect(await refused(socketFor(u.cookie))).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('refuses a cross-site origin even with a valid cookie (WebSocket hijacking)', async () => {
    const u = await login(['Software Engineer']);
    await expect(connected(socketFor(u.cookie, 'https://evil.example'))).rejects.toBeTruthy();
    await connected(socketFor(u.cookie));
  });
});

describe('live request events', () => {
  it("the employee's screen hears at once when the tea shop sees an already-accepted order; nobody else's does", async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const admin = await login(['Admin']);
    const emp = await login(['Software Engineer']);
    const other = await login(['QA Engineer']);
    const sEmp = socketFor(emp.cookie);
    const sOther = socketFor(other.cookie);
    await Promise.all([connected(sEmp), connected(sOther)]);
    const created = await order(emp);
    expect(created.status).toBe(201);
    // Accepted by an administrator (no receipt); a waiting order seen by the shop is accepted instead (next test).
    await admin.send('patch', `/tea-requests/${created.body.id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    const empGot = record(sEmp, REALTIME_EVENTS.requestSeen);
    const otherGot = record(sOther, REALTIME_EVENTS.requestSeen);

    const seen = await maker.send('post', `/tea-requests/${created.body.id}/seen`);
    expect(seen.status).toBe(200);
    await until(() => empGot.length >= 1);
    // Seeing it again sends nothing new.
    await maker.send('post', `/tea-requests/${created.body.id}/seen`);
    await settle();

    expect(empGot).toHaveLength(1);
    const ev = empGot[0]!.payload as TeaRequestEvent;
    expect(ev).toMatchObject({ requestId: created.body.id, status: 'ACCEPTED', seenAt: seen.body.seenAt });
    expect(Object.keys(ev).sort()).toEqual(['at', 'eventId', 'requestId', 'requestNo', 'scheduledFor', 'seenAt', 'status', 'version']);
    expect(otherGot).toEqual([]);
  });

  it("opening the order from the notification turns the employee's order to accepted (\"Done\") and seen, live", async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const sEmp = socketFor(emp.cookie);
    await connected(sEmp);
    const created = await order(emp);
    const empGot = record(sEmp, REALTIME_EVENTS.requestUpdated, REALTIME_EVENTS.requestSeen);

    const res = await maker.send('post', `/tea-requests/${created.body.id}/seen`, { open: true });
    expect(res.status).toBe(200);
    await until(() => empGot.some((g) => g.event === REALTIME_EVENTS.requestUpdated));
    // Opening it again sends nothing new.
    await maker.send('post', `/tea-requests/${created.body.id}/seen`, { open: true });
    await settle();

    expect(empGot).toHaveLength(1);
    expect(empGot[0]!.payload).toMatchObject({ requestId: created.body.id, status: 'ACCEPTED', seenAt: res.body.seenAt });
  });

  it("an administrator opening the order sends the employee nothing", async () => {
    const admin = await login(['Admin']);
    const emp = await login(['Software Engineer']);
    const sEmp = socketFor(emp.cookie);
    await connected(sEmp);
    const created = await order(emp);
    const empGot = record(sEmp, REALTIME_EVENTS.requestUpdated, REALTIME_EVENTS.requestSeen);
    expect((await admin.send('post', `/tea-requests/${created.body.id}/seen`, { open: true })).status).toBe(200);
    await settle();
    expect(empGot).toEqual([]);
  });

  it('tea makers hear about new requests; other employees do not; events carry no personal data', async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const other = await login(['QA Engineer']);
    const sMaker = socketFor(maker.cookie);
    const sEmp = socketFor(emp.cookie);
    const sOther = socketFor(other.cookie);
    await Promise.all([connected(sMaker), connected(sEmp), connected(sOther)]);
    const makerGot = record(sMaker, REALTIME_EVENTS.requestCreated, REALTIME_EVENTS.notificationCreated);
    const empGot = record(sEmp, REALTIME_EVENTS.requestCreated);
    const otherGot = record(sOther, REALTIME_EVENTS.requestCreated, REALTIME_EVENTS.requestUpdated, REALTIME_EVENTS.notificationCreated);

    const created = await order(emp);
    expect(created.status).toBe(201);
    await until(() => makerGot.length >= 2 && empGot.length >= 1);
    await settle();

    const ev = makerGot.find((g) => g.event === REALTIME_EVENTS.requestCreated)!.payload as TeaRequestEvent;
    // scheduledFor is the delivery time and seenAt the shop's read receipt (ISO or null), not personal data.
    expect(Object.keys(ev).sort()).toEqual(['at', 'eventId', 'requestId', 'requestNo', 'scheduledFor', 'seenAt', 'status', 'version']);
    expect(ev.seenAt).toBeNull();
    expect(ev.scheduledFor).toBeNull();
    expect(ev).toMatchObject({ requestId: created.body.id, status: 'PENDING', version: 1 });
    const note = makerGot.find((g) => g.event === REALTIME_EVENTS.notificationCreated)!.payload as NotificationEvent;
    expect(note.notification).toMatchObject({ type: 'REQUEST_CREATED', requestId: created.body.id, readAt: null });
    expect(otherGot).toEqual([]);
  });

  it('the requester (and only the requester) hears each status change, with a saved notification', async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const other = await login(['QA Engineer']);
    const sEmp = socketFor(emp.cookie);
    const sOther = socketFor(other.cookie);
    await Promise.all([connected(sEmp), connected(sOther)]);
    const created = await order(emp);
    const empGot = record(sEmp, REALTIME_EVENTS.requestUpdated, REALTIME_EVENTS.notificationCreated);
    const otherGot = record(sOther, REALTIME_EVENTS.requestUpdated, REALTIME_EVENTS.notificationCreated);

    const steps: [string, string][] = [['ACCEPTED', 'PENDING'], ['PREPARING', 'ACCEPTED'], ['READY', 'PREPARING']];
    for (const [status, expectedStatus] of steps) {
      expect((await maker.send('patch', `/tea-requests/${created.body.id}/status`, { status, expectedStatus })).status).toBe(200);
    }
    await until(() => empGot.length >= 6);
    await settle();
    const updates = empGot.filter((g) => g.event === REALTIME_EVENTS.requestUpdated).map((g) => g.payload as TeaRequestEvent);
    expect(updates.map((u) => u.status)).toEqual(['ACCEPTED', 'PREPARING', 'READY']);
    expect(updates.map((u) => u.version)).toEqual([2, 3, 4]);
    const notes = empGot.filter((g) => g.event === REALTIME_EVENTS.notificationCreated).map((g) => (g.payload as NotificationEvent).notification);
    expect(notes.map((n) => n.status)).toEqual(['ACCEPTED', 'PREPARING', 'READY']);
    expect(notes[2]!.title).toContain('ready');
    expect(new Set(empGot.map((g) => (g.payload as { eventId: string }).eventId)).size).toBe(empGot.length);
    expect(otherGot).toEqual([]);

    // Persisted: still there after the fact, for a client that was offline.
    const list = await emp.get('/notifications');
    expect(list.body.total).toBe(3);
    expect(list.body.items[0]).toMatchObject({ status: 'READY', readAt: null });
    expect((await emp.get('/notifications/unread-count')).body).toEqual({ count: 3 });
  });

  it('a rejection notification includes the reason', async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const created = await order(emp);
    await maker.send('patch', `/tea-requests/${created.body.id}/status`, { status: 'REJECTED', expectedStatus: 'PENDING', reason: 'Out of milk' });
    const list = await emp.get('/notifications');
    expect(list.body.items[0]).toMatchObject({ type: 'REQUEST_STATUS_CHANGED', status: 'REJECTED', body: 'Reason: Out of milk' });
  });

  it('cancelling tells the queue, and creates no notification for the employee who cancelled', async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const sMaker = socketFor(maker.cookie);
    await connected(sMaker);
    const created = await order(emp);
    const got = record(sMaker, REALTIME_EVENTS.requestUpdated);
    await emp.send('patch', `/tea-requests/${created.body.id}/cancel`);
    await until(() => got.length === 1);
    expect(got[0]!.payload).toMatchObject({ requestId: created.body.id, status: 'CANCELLED' });
    expect((await emp.get('/notifications/unread-count')).body.count).toBe(0);
  });
});

describe('notification inbox', () => {
  it('is private: read, read-all and listing only touch your own', async () => {
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const other = await login(['QA Engineer']);
    const created = await order(emp);
    await maker.send('patch', `/tea-requests/${created.body.id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    const mine = (await emp.get('/notifications')).body.items[0];

    expect((await other.get('/notifications')).body.total).toBe(0);
    expect((await other.send('patch', `/notifications/${mine.id}/read`)).status).toBe(404);
    expect((await other.send('patch', '/notifications/read-all')).body).toEqual({ updated: 0 });
    expect((await emp.get('/notifications/unread-count')).body.count).toBe(1);

    const read = await emp.send('patch', `/notifications/${mine.id}/read`);
    expect(read.status).toBe(200);
    expect(read.body.readAt).toBeTruthy();
    const again = await emp.send('patch', `/notifications/${mine.id}/read`);
    expect(again.body.readAt).toBe(read.body.readAt);
    expect((await emp.get('/notifications?unreadOnly=true')).body.total).toBe(0);

    await maker.send('patch', `/tea-requests/${created.body.id}/status`, { status: 'PREPARING', expectedStatus: 'ACCEPTED' });
    expect((await emp.send('patch', '/notifications/read-all')).body).toEqual({ updated: 1 });
    expect(await Notification.countDocuments({ recipientId: emp.id, readAt: null })).toBe(0);
  });

  it('every active tea maker gets a saved "new request" notification', async () => {
    const before = await Notification.countDocuments({ type: 'REQUEST_CREATED' });
    const operators = await User.countDocuments({
      status: 'ACTIVE',
      roleIds: { $in: (await Role.find({ isActive: true, permissionCodes: 'MANAGE_TEA_REQUESTS' }).lean()).map((r) => r._id) },
    });
    const emp = await login(['Software Engineer']);
    await order(emp);
    expect(await Notification.countDocuments({ type: 'REQUEST_CREATED' })).toBe(before + operators);
  });
});

describe('access changes take effect on open sockets', () => {
  it('signing out disconnects that session’s socket', async () => {
    const emp = await login(['Software Engineer']);
    const s = socketFor(emp.cookie);
    await connected(s);
    const gone = new Promise<string>((r) => s.once('disconnect', r));
    await emp.send('post', '/auth/logout');
    expect(await gone).toBe('io server disconnect');
  });

  it('deactivating an employee disconnects their sockets', async () => {
    const admin = await login(['Admin']);
    const emp = await login(['Software Engineer']);
    const s = socketFor(emp.cookie);
    await connected(s);
    const gone = new Promise<string>((r) => s.once('disconnect', r));
    expect((await admin.send('patch', `/employees/${emp.id}/status`, { status: 'INACTIVE' })).status).toBe(200);
    expect(await gone).toBe('io server disconnect');
  });

  it('losing the tea maker role stops queue events at once; gaining it starts them', async () => {
    const admin = await login(['Admin']);
    const maker = await login(['Tea Maker / Shop Operator']);
    const emp = await login(['Software Engineer']);
    const s = socketFor(maker.cookie);
    await connected(s);
    const got = record(s, REALTIME_EVENTS.requestCreated);

    const engineer = String((await Role.findOne({ name: 'Software Engineer' }).lean())!._id);
    const teaMaker = String((await Role.findOne({ name: 'Tea Maker / Shop Operator' }).lean())!._id);
    expect((await admin.send('put', `/employees/${maker.id}/roles`, { roleIds: [engineer] })).status).toBe(200);
    await rt.revalidateNow();
    await order(emp);
    await settle();
    expect(got).toEqual([]);

    expect((await admin.send('put', `/employees/${maker.id}/roles`, { roleIds: [teaMaker] })).status).toBe(200);
    await rt.revalidateNow();
    await order(emp, 2);
    await until(() => got.length === 1);
  });

  it('removing a permission from a role stops queue events for everyone holding it', async () => {
    const admin = await login(['Admin']);
    await admin.send('post', '/roles', { name: 'Night Shift', permissionCodes: ['MANAGE_TEA_REQUESTS', 'VIEW_ALL_REQUESTS'] });
    const night = await login(['Night Shift']);
    const emp = await login(['Software Engineer']);
    const s = socketFor(night.cookie);
    await connected(s);
    const got = record(s, REALTIME_EVENTS.requestCreated);
    const role = (await Role.findOne({ name: 'Night Shift' }).lean())!;
    await admin.send('put', `/roles/${role._id}/permissions`, { permissionCodes: ['VIEW_ALL_REQUESTS'] });
    await rt.revalidateNow();
    await order(emp);
    await settle();
    expect(got).toEqual([]);
  });
});

describe('session lifetime and connection limits', () => {
  const sessionOf = async (userId: string) => (await Session.findOne({ userId }).lean())!;

  it('re-checking sockets never extends the session; the user\'s own requests do', async () => {
    const emp = await login(['Software Engineer']);
    const s = socketFor(emp.cookie);
    await connected(s);
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    await Session.updateOne({ userId: emp.id }, { $set: { lastSeenAt: hourAgo } });
    const before = await sessionOf(emp.id);

    await rt.revalidateNow();
    const afterSweep = await sessionOf(emp.id);
    expect(afterSweep.lastSeenAt.getTime()).toBe(hourAgo.getTime());
    expect(afterSweep.expiresAt.getTime()).toBe(before.expiresAt.getTime());

    await emp.get('/auth/me');
    expect((await sessionOf(emp.id)).lastSeenAt.getTime()).toBeGreaterThan(hourAgo.getTime());
  });

  it('a session that idles out is dropped from its open socket at the next check', async () => {
    const emp = await login(['Software Engineer']);
    const s = socketFor(emp.cookie);
    await connected(s);
    const gone = new Promise<string>((r) => s.once('disconnect', r));
    await Session.updateOne({ userId: emp.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await rt.revalidateNow();
    expect(await gone).toBe('io server disconnect');
  });

  it(`refuses more than ${MAX_SOCKETS_PER_USER} sockets for one user`, async () => {
    const emp = await login(['Software Engineer']);
    for (let i = 0; i < MAX_SOCKETS_PER_USER; i++) await connected(socketFor(emp.cookie));
    expect(await refused(socketFor(emp.cookie))).toBe('TOO_MANY_CONNECTIONS');
    // Other users are unaffected.
    const other = await login(['Software Engineer']);
    await connected(socketFor(other.cookie));
  });
});

describe('direct connection with a ticket (web app and API on different domains)', () => {
  function socketWithTicket(ticket: unknown, origin = ORIGIN, transports: ('websocket' | 'polling')[] = ['websocket']): Socket {
    const s = connect(url, { path: SOCKET_PATH, transports, reconnection: false, forceNew: true, auth: { ticket }, extraHeaders: { Origin: origin } });
    open.push(s);
    return s;
  }
  const ticketFor = async (who: Awaited<ReturnType<typeof login>>) => {
    const res = await who.send('post', '/realtime/ticket');
    expect(res.status).toBe(200);
    return res.body as { ticket: string; expiresAt: string };
  };

  it('issues tickets only to a signed-in caller from the app origin', async () => {
    expect((await request(app).post('/api/realtime/ticket').set('Origin', ORIGIN)).status).toBe(401);
    const who = await login(['Software Engineer']);
    const res = await request(app).post('/api/realtime/ticket').set('Cookie', who.cookie).set('Origin', 'https://evil.example.com');
    expect(res.status).toBe(403);
    const { ticket, expiresAt } = await ticketFor(who);
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(60_000);
  });

  it('connects without a cookie and receives the user\'s own events', async () => {
    const who = await login(['Software Engineer']);
    const maker = await login(['Tea Maker / Shop Operator']);
    const s = socketWithTicket((await ticketFor(who)).ticket);
    await connected(s);
    const got = record(s, REALTIME_EVENTS.notificationCreated);
    const placed = await order(who);
    await maker.send('patch', `/tea-requests/${placed.body.id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    await until(() => got.length > 0);
  });

  it('works over long-polling from the app origin (CORS)', async () => {
    const who = await login(['Software Engineer']);
    const polled = await fetch(`${url}${SOCKET_PATH}/?EIO=4&transport=polling`, { headers: { Origin: ORIGIN } });
    expect(polled.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(polled.headers.get('access-control-allow-credentials')).toBeNull();
    const s = socketWithTicket((await ticketFor(who)).ticket, ORIGIN, ['polling']);
    await connected(s);
  });

  it('accepts each ticket once', async () => {
    const who = await login(['Software Engineer']);
    const { ticket } = await ticketFor(who);
    await connected(socketWithTicket(ticket));
    expect(await refused(socketWithTicket(ticket))).toBe('UNAUTHENTICATED');
  });

  it.each([['garbage'], [''], [123], [{ $gt: '' }], ['A'.repeat(43)]])('refuses ticket %j', async (ticket) => {
    expect(await refused(socketWithTicket(ticket))).toBe('UNAUTHENTICATED');
  });

  it('refuses an expired ticket', async () => {
    const who = await login(['Software Engineer']);
    const { ticket } = await ticketFor(who);
    const { RealtimeTicket } = await import('../src/models/index.js');
    await RealtimeTicket.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await refused(socketWithTicket(ticket))).toBe('UNAUTHENTICATED');
  });

  it('refuses a ticket from another origin', async () => {
    const who = await login(['Software Engineer']);
    const s = socketWithTicket((await ticketFor(who)).ticket, 'https://evil.example.com');
    await expect(connected(s)).rejects.toBeTruthy();
  });

  it('refuses a ticket whose session has ended, and drops the socket on sign-out', async () => {
    const who = await login(['Software Engineer']);
    const early = (await ticketFor(who)).ticket;
    const live = socketWithTicket((await ticketFor(who)).ticket);
    await connected(live);
    const dropped = new Promise<string>((r) => live.once('disconnect', (reason) => r(reason)));
    await who.send('post', '/auth/logout');
    expect(await dropped).toBe('io server disconnect');
    expect(await refused(socketWithTicket(early))).toBe('UNAUTHENTICATED');
  });

  it('keeps tickets out of the database in plain text', async () => {
    const who = await login(['Software Engineer']);
    const { ticket } = await ticketFor(who);
    const { RealtimeTicket } = await import('../src/models/index.js');
    const stored = await RealtimeTicket.find().lean();
    expect(JSON.stringify(stored)).not.toContain(ticket);
  });
});
