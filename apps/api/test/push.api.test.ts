import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { PushSubscription, TeaItem, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { configurePush, type PushSendOptions, type PushTarget } from '../src/services/push.js';
import { type Agent, ORIGIN, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

const PUBLIC_KEY = Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url');

interface Sent {
  target: PushTarget;
  payload: { title: string; body?: string; url: string; tag?: string };
  options: PushSendOptions;
}
let sent: Sent[] = [];
/** Endpoint → HTTP status the fake push service answers with (default: delivered). */
let failures = new Map<string, number>();

function enablePush() {
  configurePush({
    publicKey: PUBLIC_KEY,
    transport: async (target, body, options) => {
      const code = failures.get(target.endpoint);
      if (code) throw Object.assign(new Error(`push service said ${code}`), { statusCode: code });
      sent.push({ target, payload: JSON.parse(body) as Sent['payload'], options });
    },
  });
}

afterEach(() => {
  configurePush(null);
  sent = [];
  failures = new Map();
});

const subscription = (host = 'fcm.googleapis.com', path = '/fcm/send/') => ({
  endpoint: `https://${host}${path}${randomBytes(12).toString('hex')}`,
  expirationTime: null,
  keys: {
    p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  },
});

const employee = async (opts: Parameters<typeof createUser>[1] = {}) => {
  const u = await createUser(deps, { roles: ['Software Engineer'], ...opts });
  return { ...u, agent: await signIn(app, u) };
};

let maker: Agent;
let admin: Agent;
let plainTea: string;

beforeAll(async () => {
  await seedDatabase(silentLogger);
  maker = await signIn(app, await createUser(deps, { roles: ['Tea Maker / Shop Operator'] }));
  admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
  plainTea = String((await TeaItem.findOne({ name: 'Plain Tea' }).lean())!._id);
});

const subscribe = (agent: Agent, body: unknown) => send(agent, 'post', '/api/notifications/push/subscribe', body);
const move = (id: string, status: string, expectedStatus: string, reason?: string) =>
  send(maker, 'patch', `/api/tea-requests/${id}/status`, { status, expectedStatus, ...(reason ? { reason } : {}) });

async function placeOrder(agent: Agent): Promise<string> {
  const res = await send(agent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity: 1 }] });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('GET /api/notifications/vapid-public-key', () => {
  it('needs a session', async () => {
    const { default: request } = await import('supertest');
    expect((await request(app).get('/api/notifications/vapid-public-key')).status).toBe(401);
  });

  it('reports push as off when the server has no keys', async () => {
    const { agent } = await employee();
    expect((await agent.get('/api/notifications/vapid-public-key')).body).toEqual({ enabled: false, publicKey: null });
  });

  it('returns the public key when push is set up', async () => {
    enablePush();
    const { agent } = await employee();
    expect((await agent.get('/api/notifications/vapid-public-key')).body).toEqual({ enabled: true, publicKey: PUBLIC_KEY });
  });
});

describe('POST /api/notifications/push/subscribe', () => {
  it('is refused while push is not set up', async () => {
    const { agent } = await employee();
    const res = await subscribe(agent, subscription());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PUSH_DISABLED');
  });

  it('stores the browser for the caller, once per endpoint', async () => {
    enablePush();
    const u = await employee();
    const sub = subscription();
    const res = await subscribe(u.agent, sub);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ devices: 1 });
    expect((await subscribe(u.agent, sub)).body).toEqual({ devices: 1 });
    const saved = await PushSubscription.find({ userId: u.id }).lean();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ endpoint: sub.endpoint, keys: sub.keys });
  });

  it.each([
    ['plain http', 'http://fcm.googleapis.com/fcm/send/x'],
    ['an internal address', 'https://169.254.169.254/latest/meta-data'],
    ['localhost', 'https://localhost:4000/api'],
    ['an unknown host', 'https://evil.example.com/push'],
    ['a look-alike host', 'https://fcm.googleapis.com.evil.example.com/x'],
    ['a bare suffix', 'https://push.apple.com/x'],
    ['an explicit port', 'https://fcm.googleapis.com:8443/fcm/send/x'],
    ['credentials in the URL', 'https://user:pw@fcm.googleapis.com/fcm/send/x'],
  ])('rejects %s as the endpoint', async (_label, endpoint) => {
    enablePush();
    const { agent } = await employee();
    const res = await subscribe(agent, { ...subscription(), endpoint });
    expect(res.status).toBe(400);
    expect(await PushSubscription.countDocuments({ endpoint })).toBe(0);
  });

  it.each([
    ['Firefox', 'updates.push.services.mozilla.com', '/wpush/v2/'],
    ['Safari / iPhone', 'web.push.apple.com', '/Q'],
    ['Edge on Windows', 'wns2-par02p.notify.windows.com', '/w/?token='],
  ])('accepts %s push services', async (_label, host, path) => {
    enablePush();
    const { agent } = await employee();
    expect((await subscribe(agent, subscription(host, path))).status).toBe(200);
  });

  it('rejects malformed keys and unknown fields', async () => {
    enablePush();
    const { agent } = await employee();
    const good = subscription();
    for (const bad of [
      { ...good, keys: { ...good.keys, p256dh: randomBytes(32).toString('base64url') } },
      { ...good, keys: { ...good.keys, auth: 'not base64!' } },
      { ...good, keys: { p256dh: good.keys.p256dh } },
      { ...good, extra: true },
      { endpoint: { $gt: '' }, keys: good.keys },
    ]) {
      expect((await subscribe(agent, bad)).status).toBe(400);
    }
  });

  it('moves a shared browser to whoever subscribed last', async () => {
    enablePush();
    const a = await employee();
    const b = await employee();
    const sub = subscription();
    await subscribe(a.agent, sub);
    await subscribe(b.agent, sub);
    const saved = await PushSubscription.find({ endpoint: sub.endpoint }).lean();
    expect(saved).toHaveLength(1);
    expect(String(saved[0]!.userId)).toBe(b.id);
  });

  it('keeps at most 10 devices per person, dropping the oldest', async () => {
    enablePush();
    const u = await employee();
    const subs = Array.from({ length: 11 }, () => subscription());
    for (const s of subs) await subscribe(u.agent, s);
    const left = await PushSubscription.find({ userId: u.id }).lean();
    expect(left).toHaveLength(10);
    expect(left.map((d) => d.endpoint)).not.toContain(subs[0]!.endpoint);
  });

  it('refuses requests from another origin', async () => {
    enablePush();
    const { agent } = await employee();
    const res = await agent.post('/api/notifications/push/subscribe').set('Origin', 'https://evil.example.com').send(subscription());
    expect(res.status).toBe(403);
    expect(ORIGIN).not.toBe('https://evil.example.com');
  });
});

describe('POST /api/notifications/push/unsubscribe', () => {
  it("removes only the caller's own browser", async () => {
    enablePush();
    const a = await employee();
    const b = await employee();
    const sub = subscription();
    await subscribe(a.agent, sub);

    const other = await send(b.agent, 'post', '/api/notifications/push/unsubscribe', { endpoint: sub.endpoint });
    expect(other.body).toMatchObject({ removed: false });
    expect(await PushSubscription.countDocuments({ endpoint: sub.endpoint })).toBe(1);

    const own = await send(a.agent, 'post', '/api/notifications/push/unsubscribe', { endpoint: sub.endpoint });
    expect(own.body).toEqual({ removed: true, devices: 0 });
    expect(await PushSubscription.countDocuments({ endpoint: sub.endpoint })).toBe(0);
  });

  it('works even after push was switched off on the server', async () => {
    enablePush();
    const u = await employee();
    const sub = subscription();
    await subscribe(u.agent, sub);
    configurePush(null);
    expect((await send(u.agent, 'post', '/api/notifications/push/unsubscribe', { endpoint: sub.endpoint })).body.removed).toBe(true);
  });
});

describe('order updates on the phone', () => {
  const waitForSends = (n: number) => vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(n), { timeout: 3000 });

  it('sends every status change to all of the requester\'s devices', async () => {
    enablePush();
    const u = await employee();
    const phone = subscription();
    const laptop = subscription('updates.push.services.mozilla.com', '/wpush/v2/');
    await subscribe(u.agent, phone);
    await subscribe(u.agent, laptop);
    const id = await placeOrder(u.agent);

    await move(id, 'ACCEPTED', 'PENDING');
    await waitForSends(2);
    expect(new Set(sent.map((s) => s.target.endpoint))).toEqual(new Set([phone.endpoint, laptop.endpoint]));
    expect(sent[0]!.payload).toMatchObject({ url: '/dashboard', tag: `request-${id}` });
    expect(sent[0]!.payload.title).toMatch(/^✅ Request #\d+ accepted$/);
    expect(sent[0]!.options).toMatchObject({ urgency: 'normal', topic: `r${id}` });
    expect(sent.find((s) => s.target.endpoint === phone.endpoint)!.target.keys).toEqual(phone.keys);

    sent = [];
    await move(id, 'PREPARING', 'ACCEPTED');
    await waitForSends(2);
    sent = [];
    await move(id, 'READY', 'PREPARING');
    await waitForSends(2);
    expect(sent[0]!.payload.title).toMatch(/^☕ Your tea is ready \(#\d+\)$/);
    expect(sent[0]!.payload.body).toBe('1 × Plain Tea is ready.');
    expect(sent[0]!.options.urgency).toBe('high');

    sent = [];
    await move(id, 'DELIVERED', 'READY');
    await waitForSends(2);
    expect(sent[0]!.payload.title).toMatch(/^🙌 Request #\d+ delivered$/);
  });

  it('includes the reason when an order is rejected', async () => {
    enablePush();
    const u = await employee();
    await subscribe(u.agent, subscription());
    const id = await placeOrder(u.agent);
    await move(id, 'REJECTED', 'PENDING', 'Out of milk');
    await waitForSends(1);
    expect(sent[0]!.payload).toMatchObject({ body: 'Reason: Out of milk' });
    expect(sent[0]!.payload.title).toMatch(/^❌ /);
    expect(sent[0]!.options.urgency).toBe('high');
  });

  it("sends each new request to the tea makers' phones, not to the person who ordered", async () => {
    enablePush();
    const shop = await signIn(app, await createUser(deps, { roles: ['Tea Maker / Shop Operator'] }));
    const shopPhone = subscription();
    await subscribe(shop, shopPhone);
    const u = await employee();
    const ownPhone = subscription();
    await subscribe(u.agent, ownPhone);
    sent = [];

    const id = await placeOrder(u.agent);
    await waitForSends(1);
    const toShop = sent.filter((s) => s.target.endpoint === shopPhone.endpoint);
    expect(toShop).toHaveLength(1);
    // Intended change (docs/order-seen.md): the tap opens this order, not just the board.
    expect(toShop[0]!.payload).toMatchObject({ url: `/tea-shop?order=${id}`, tag: `new-request-${id}`, requestId: id });
    expect(toShop[0]!.payload.title).toMatch(/^🔔 /);
    expect(toShop[0]!.options).toMatchObject({ urgency: 'high', topic: `n${id}`, ttl: 3600 });
    expect(sent.some((s) => s.target.endpoint === ownPhone.endpoint)).toBe(false);
    // Leave no tea-shop device behind: later tests count every send.
    await send(shop, 'post', '/api/notifications/push/unsubscribe', { endpoint: shopPhone.endpoint }).expect(200);
  });

  it("is a teaser on the tea maker's phone: no name and no drink, in the tea maker's language", async () => {
    enablePush();
    const shop = await signIn(app, await createUser(deps, { roles: ['Tea Maker / Shop Operator'] }));
    await send(shop, 'put', '/api/auth/me/preferences', { preferredLanguage: 'si' });
    const shopPhone = subscription();
    await subscribe(shop, shopPhone);
    const u = await employee();
    await User.updateOne({ _id: u.id }, { $set: { fullName: 'Kamal Teaser' } });
    sent = [];

    const id = await placeOrder(u.agent);
    await waitForSends(1);
    const toShop = sent.find((s) => s.target.endpoint === shopPhone.endpoint)!;
    expect(toShop.payload).toEqual({
      title: '🔔 නව ඇණවුමක් ලැබී ඇත',
      body: 'විස්තර බැලීමට ඔබන්න.',
      url: `/tea-shop?order=${id}`,
      tag: `new-request-${id}`,
      requestId: id,
    });
    const text = JSON.stringify(toShop.payload);
    expect(text).not.toMatch(/Kamal|Plain Tea/);
    // The in-app bell, behind sign-in, keeps the details.
    const bell = await shop.get('/api/notifications?pageSize=1');
    expect(bell.body.items[0].body).toContain('Kamal Teaser');
    await send(shop, 'post', '/api/notifications/push/unsubscribe', { endpoint: shopPhone.endpoint }).expect(200);
  });

  it("is written in the requester's language", async () => {
    enablePush();
    const u = await employee();
    await send(u.agent, 'put', '/api/auth/me/preferences', { preferredLanguage: 'ta' });
    await subscribe(u.agent, subscription());
    const id = await placeOrder(u.agent);
    await move(id, 'ACCEPTED', 'PENDING');
    await move(id, 'PREPARING', 'ACCEPTED');
    await move(id, 'READY', 'PREPARING');
    await vi.waitFor(() => expect(sent.some((s) => s.payload.title.startsWith('☕'))).toBe(true), { timeout: 3000 });
    expect(sent.find((s) => s.payload.title.startsWith('☕'))!.payload.title).toMatch(/^☕ உங்கள் தேநீர் தயார்/);
  });

  it('deletes devices the push service reports as gone (404/410) and keeps the others', async () => {
    enablePush();
    const u = await employee();
    const gone = subscription();
    const expired = subscription();
    const flaky = subscription();
    const fine = subscription();
    for (const s of [gone, expired, flaky, fine]) await subscribe(u.agent, s);
    failures.set(gone.endpoint, 410);
    failures.set(expired.endpoint, 404);
    failures.set(flaky.endpoint, 500);

    const id = await placeOrder(u.agent);
    await move(id, 'ACCEPTED', 'PENDING');
    // Dead devices are deleted first and the delivery time is saved just after: wait for both steps.
    await vi.waitFor(
      async () => {
        const left = await PushSubscription.find({ userId: u.id }).lean();
        expect(left.map((d) => d.endpoint).sort()).toEqual([flaky.endpoint, fine.endpoint].sort());
        expect(left.find((d) => d.endpoint === fine.endpoint)!.lastSuccessAt).toBeInstanceOf(Date);
        expect(left.find((d) => d.endpoint === flaky.endpoint)!.lastSuccessAt).toBeNull();
      },
      { timeout: 3000 },
    );
  });

  it('does not fail or slow the status change when the push service is down', async () => {
    enablePush();
    const u = await employee();
    const sub = subscription();
    await subscribe(u.agent, sub);
    failures.set(sub.endpoint, 503);
    const id = await placeOrder(u.agent);
    const res = await move(id, 'ACCEPTED', 'PENDING');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACCEPTED');
  });

  it('sends nothing to other people', async () => {
    enablePush();
    const requester = await employee();
    const bystander = await employee();
    await subscribe(requester.agent, subscription());
    const other = subscription();
    await subscribe(bystander.agent, other);
    const id = await placeOrder(requester.agent);
    await move(id, 'ACCEPTED', 'PENDING');
    await waitForSends(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(sent.map((s) => s.target.endpoint)).not.toContain(other.endpoint);
  });

  it('removes every device when the account is deactivated', async () => {
    enablePush();
    const u = await employee();
    await subscribe(u.agent, subscription());
    await subscribe(u.agent, subscription());
    const res = await send(admin, 'patch', `/api/employees/${u.id}/status`, { status: 'INACTIVE' });
    expect(res.status).toBe(200);
    expect(await PushSubscription.countDocuments({ userId: u.id })).toBe(0);
  });

  it('skips devices of an inactive user even if some remain', async () => {
    enablePush();
    const u = await employee();
    await subscribe(u.agent, subscription());
    const id = await placeOrder(u.agent);
    await User.updateOne({ _id: u.id }, { $set: { status: 'INACTIVE' } });
    await move(id, 'ACCEPTED', 'PENDING');
    await new Promise((r) => setTimeout(r, 200));
    expect(sent).toHaveLength(0);
  });
});

describe('POST /api/notifications/push/test', () => {
  it('says so when no device is set up', async () => {
    enablePush();
    const { agent } = await employee();
    const res = await send(agent, 'post', '/api/notifications/push/test');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NO_PUSH_DEVICE');
  });

  it("sends a test message to the caller's devices in their language", async () => {
    enablePush();
    const u = await employee();
    await send(u.agent, 'put', '/api/auth/me/preferences', { preferredLanguage: 'si' });
    await subscribe(u.agent, subscription());
    const res = await send(u.agent, 'post', '/api/notifications/push/test');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: 1, removed: 0, failed: 0 });
    expect(sent[0]!.payload.title).toBe('දුරකථන දැනුම්දීම් ක්‍රියාත්මකයි');
  });
});
