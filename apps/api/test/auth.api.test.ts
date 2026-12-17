import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Session, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { silentLogger } from '../src/lib/logger.js';
import { ORIGIN, PASSWORD, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

beforeAll(async () => {
  await seedDatabase(silentLogger);
});

describe('POST /api/auth/login', () => {
  it('signs in, sets a hardened session cookie and returns effective permissions', async () => {
    const u = await createUser(deps, { roles: ['QA Engineer'] });
    const res = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email.toUpperCase(), password: u.password });
    expect(res.status).toBe(200);
    const cookie = res.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/^tea_sid=[A-Za-z0-9_-]{43};/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(res.body.permissions).toEqual(['CANCEL_OWN_REQUEST', 'CREATE_TEA_REQUEST', 'VIEW_OWN_REQUESTS']);
    expect(res.body.roles).toEqual([expect.objectContaining({ name: 'QA Engineer' })]);
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordHash/);
  });

  it('stores only a hash of the session token', async () => {
    const u = await createUser(deps);
    const res = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
    const token = /tea_sid=([^;]+)/.exec(res.headers['set-cookie']![0]!)![1]!;
    expect(await Session.exists({ tokenHash: token })).toBeNull();
    expect(await Session.countDocuments({ userId: u.id })).toBe(1);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const u = await createUser(deps);
    const wrong = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: 'wrong-password' });
    const unknown = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: 'nobody@example.com', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('refuses disabled users', async () => {
    const u = await createUser(deps, { status: 'INACTIVE' });
    const res = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    ['operator injection in email', { email: { $ne: null }, password: 'x' }],
    ['operator injection in password', { email: 'a@example.com', password: { $gt: '' } }],
    ['client-supplied role', { email: 'a@example.com', password: 'x', role: 'admin' }],
  ])('rejects %s with 400', async (_n, body) => {
    const res = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks state-changing requests without the app Origin (CSRF)', async () => {
    const u = await createUser(deps);
    const none = await request(app).post('/api/auth/login').send({ email: u.email, password: u.password });
    const evil = await request(app).post('/api/auth/login').set('Origin', 'https://evil.example').send({ email: u.email, password: u.password });
    expect(none.status).toBe(403);
    expect(evil.status).toBe(403);
  });

  it('rate-limits repeated failures for one account', async () => {
    const fresh = makeApp(deps);
    const u = await createUser(deps);
    const attempt = () => request(fresh).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: 'wrong-password' });
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    // Even the right password is refused while the account is throttled.
    const right = await request(fresh).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
    expect(right.status).toBe(429);
  });

  it('audits failures without storing the attempted password', async () => {
    await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: 'ghost@example.com', password: 'my-secret-guess' });
    const entries = await AuditLog.find({ action: 'LOGIN_FAILED' }).lean();
    expect(entries.length).toBeGreaterThan(0);
    expect(JSON.stringify(entries)).not.toContain('my-secret-guess');
  });

  it('records lastLoginAt', async () => {
    const u = await createUser(deps);
    await signIn(app, u);
    expect((await User.findById(u.id).lean())!.lastLoginAt).toBeInstanceOf(Date);
  });
});

describe('session lifecycle', () => {
  it('GET /auth/me requires a session', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('logout revokes the session server-side (a replayed cookie is useless)', async () => {
    const u = await createUser(deps);
    const login = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
    const cookie = login.headers['set-cookie']![0]!.split(';')[0]!;
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(200);
    const out = await request(app).post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('logging in again discards the previous session (fixation defence)', async () => {
    const u = await createUser(deps);
    const agent = await signIn(app, u);
    await send(agent, 'post', '/api/auth/login', { email: u.email, password: u.password }).expect(200);
    expect(await Session.countDocuments({ userId: u.id })).toBe(1);
  });

  it('expired sessions are rejected even before the TTL monitor deletes them', async () => {
    const u = await createUser(deps);
    const agent = await signIn(app, u);
    await Session.updateMany({ userId: u.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('rejects malformed and forged cookies', async () => {
    expect((await request(app).get('/api/auth/me').set('Cookie', 'tea_sid=abc')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Cookie', `tea_sid=${'A'.repeat(43)}`)).status).toBe(401);
  });

  it('deactivation ends a live session immediately', async () => {
    const u = await createUser(deps);
    const agent = await signIn(app, u);
    await User.updateOne({ _id: u.id }, { $set: { status: 'INACTIVE' } });
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect(await Session.countDocuments({ userId: u.id })).toBe(0);
  });
});

describe('temporary passwords and POST /auth/change-password', () => {
  it('a user with a temporary password can only see /me and change the password', async () => {
    const u = await createUser(deps, { roles: ['Admin'], mustChangePassword: true });
    const agent = await signIn(app, u);
    expect((await agent.get('/api/auth/me')).body.mustChangePassword).toBe(true);
    const blocked = await agent.get('/api/employees');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    await send(agent, 'post', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'brand-new-passphrase-42' }).expect(204);
    expect((await agent.get('/api/employees')).status).toBe(200);
  });

  it('changing the password signs out other devices but keeps this one', async () => {
    const u = await createUser(deps);
    const laptop = await signIn(app, u);
    const phone = await signIn(app, u);
    await send(laptop, 'post', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'brand-new-passphrase-42' }).expect(204);
    expect((await laptop.get('/api/auth/me')).status).toBe(200);
    expect((await phone.get('/api/auth/me')).status).toBe(401);
    await signIn(app, { email: u.email, password: 'brand-new-passphrase-42' });
  });

  it('rejects a wrong current password, short passwords and passwords containing the email name', async () => {
    const u = await createUser(deps, { email: 'nimal.silva@example.com' });
    const agent = await signIn(app, u);
    expect((await send(agent, 'post', '/api/auth/change-password', { currentPassword: 'nope', newPassword: 'brand-new-passphrase-42' })).status).toBe(400);
    expect((await send(agent, 'post', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'short' })).status).toBe(400);
    const named = await send(agent, 'post', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'NIMAL.SILVA-is-me-2026' });
    expect(named.status).toBe(400);
    // Says exactly which word to avoid, and never echoes the password.
    expect(named.body.error.details).toEqual([{ path: 'newPassword', message: 'Must not contain "nimal.silva" (from your email)' }]);
    expect(JSON.stringify(named.body)).not.toContain('is-me-2026');
  });

  it('does not check one- or two-letter email names, which would rule out almost any password', async () => {
    const u = await createUser(deps, { email: 'ab@example.com' });
    const agent = await signIn(app, u);
    await send(agent, 'post', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'a cab ride to the lab 42' }).expect(204);
  });
});

describe('HTTP hardening', () => {
  it('sets security headers, no-store and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns JSON errors for unknown routes, malformed JSON and oversize bodies', async () => {
    expect((await request(app).get('/api/nope')).body.error.code).toBe('NOT_FOUND');
    const bad = await request(app).post('/api/auth/login').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    const big = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: 'a@b.co', password: 'x'.repeat(40_000) });
    expect(big.status).toBe(413);
  });
});
