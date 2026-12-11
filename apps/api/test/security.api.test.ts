import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { seedDatabase } from '../src/seed/seed.js';
import { ORIGIN, createUser, makeApp, makeDeps, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps({ API_RATE_LIMIT_PER_MINUTE: '12' });
const app = makeApp(deps);

beforeAll(async () => {
  await seedDatabase(silentLogger);
});

describe('general API rate limit', () => {
  it('limits each session separately, so colleagues behind one office IP are not blocked together', async () => {
    const a = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
    const b = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) statuses.push((await a.get('/api/auth/me')).status);
    expect(statuses.slice(0, 12).every((s) => s === 200)).toBe(true);
    const limited = await a.get('/api/auth/me');
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['ratelimit-policy']).toBeDefined();
    expect((await b.get('/api/auth/me')).status).toBe(200);
  });

  it('limits anonymous callers per IP but never the health check', async () => {
    for (let i = 0; i < 14; i++) await request(app).get('/api/tea-items');
    expect((await request(app).get('/api/tea-items')).status).toBe(429);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

// Fresh limiter state: the tests above use up the anonymous budget on purpose.
const plainDeps = makeDeps();
const plain = makeApp(plainDeps);

describe('response hardening', () => {
  it('sends security headers and never caches API responses', async () => {
    const res = await request(plain).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('does not reveal internals in errors', async () => {
    const res = await request(plain).post('/api/auth/login').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|node_modules|SyntaxError|at /);
    const unknown = await request(plain).get('/api/does-not-exist');
    expect(unknown.status).toBe(404);
    expect(Object.keys(unknown.body.error).sort()).toEqual(['code', 'message', 'requestId']);
  });

  it('rejects operator injection in queries and bodies', async () => {
    const res = await request(plain).post('/api/auth/login').set('Origin', ORIGIN).send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(400);
    // The simple query parser never builds objects from brackets.
    const a = await signIn(plain, await createUser(plainDeps, { roles: ['Software Engineer'] }));
    const q = await a.get('/api/tea-requests?status[$ne]=PENDING');
    expect(q.status).toBe(400);
  });
});

describe('operational logging', () => {
  it('logs the request lifecycle with identifiers only, never personal data or secrets', async () => {
    const lines: { msg: string; meta: Record<string, unknown> }[] = [];
    const capture = {
      info: (msg: string, meta?: Record<string, unknown>) => lines.push({ msg, meta: meta ?? {} }),
      warn: (msg: string, meta?: Record<string, unknown>) => lines.push({ msg, meta: meta ?? {} }),
      error: (msg: string, meta?: Record<string, unknown>) => lines.push({ msg, meta: meta ?? {} }),
    };
    const logDeps = makeDeps({}, capture);
    const logApp = makeApp(logDeps);
    const user = await createUser(logDeps, { roles: ['Software Engineer'] });
    const agent = await signIn(logApp, user);
    const menu = (await agent.get('/api/tea-items')).body;
    const item = (Array.isArray(menu) ? menu : menu.items)[0];
    const res = await agent.post('/api/tea-requests').set('Origin', ORIGIN).send({ items: [{ teaItemId: item.id, quantity: 1 }], instructions: 'Secret room 42' });
    expect(res.status).toBe(201);
    await agent.patch(`/api/tea-requests/${res.body.id}/cancel`).set('Origin', ORIGIN).send({});

    const created = lines.find((l) => l.msg === 'tea request created');
    expect(created?.meta).toMatchObject({ teaRequestId: res.body.id, requestNo: res.body.requestNo, userId: user.id });
    expect(lines.find((l) => l.msg === 'tea request status changed')?.meta).toMatchObject({ status: 'CANCELLED' });
    const all = JSON.stringify(lines);
    expect(all).not.toContain('Secret room 42');
    expect(all).not.toContain(user.password);
    expect(all).not.toMatch(/tea_sid=|passwordHash/);
  });
});
