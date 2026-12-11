import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Department, Notification, Role, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { silentLogger } from '../src/lib/logger.js';
import { ORIGIN, PASSWORD, createUser, makeApp, makeDeps, roleId, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
// One proxy hop, so each test's X-Forwarded-For gives it its own sign-up budget.
const deps = makeDeps({ TRUST_PROXY_HOPS: '1' });
const app = makeApp(deps);
let n = 0;

beforeAll(async () => {
  await seedDatabase(silentLogger);
});

async function kamal(overrides: Record<string, unknown> = {}) {
  n += 1;
  return {
    fullName: 'Kamal Perera',
    email: `kamal${n}@example.com`,
    roleId: await roleId('QA Engineer'),
    password: PASSWORD,
    ...overrides,
  };
}

/** Each sign-up gets its own address, so the per-address limit doesn't interfere between tests. */
let ip = 0;
const register = (body: unknown) =>
  request(app).post('/api/auth/register').set('Origin', ORIGIN).set('X-Forwarded-For', `198.51.100.${++ip}`).send(body as object);

describe('GET /api/auth/register/options', () => {
  it('lists only active roles an administrator opened for sign-up', async () => {
    const res = await request(app).get('/api/auth/register/options');
    expect(res.status).toBe(200);
    const names = res.body.roles.map((r: { name: string }) => r.name);
    expect(names).toContain('QA Engineer');
    expect(names).not.toContain('Admin');
    expect(names).not.toContain('Tea Maker / Shop Operator');
    expect(res.body.departments).toBeUndefined();
    // Names only: no permission codes or internal flags leak to the public form.
    expect(JSON.stringify(res.body)).not.toMatch(/permission|isSystem|userCount/i);
  });
});

describe('POST /api/auth/register', () => {
  it('creates a PENDING account with the chosen role, that cannot sign in until approved', async () => {
    const body = await kamal();
    const res = await register(body);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'PENDING', statusToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    expect(res.headers['set-cookie']).toBeUndefined();

    const user = await User.findOne({ email: body.email }).select('+passwordHash').lean();
    expect(user).toMatchObject({ status: 'PENDING', mustChangePassword: false });
    expect(user!.employeeId).toMatch(/^SU-[0-9A-F]{8}$/);
    expect(user!.departmentId).toBeUndefined(); // set by the administrator on approval
    expect(user!.roleIds.map(String)).toEqual([body.roleId]);
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await AuditLog.exists({ action: 'EMPLOYEE_REGISTERED', targetId: String(user!._id) })).not.toBeNull();

    const login = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: body.email, password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_PENDING');
    expect(login.headers['set-cookie']).toBeUndefined();
  });

  it('does not reveal the pending state to someone with the wrong password', async () => {
    const body = await kamal();
    await register(body);
    const login = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: body.email, password: 'wrong-password-123' });
    expect(login.status).toBe(401);
    expect(login.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses roles that are not open for sign-up (Admin, Tea Maker) and inactive ones', async () => {
    for (const name of ['Admin', 'Tea Maker / Shop Operator']) {
      const res = await register(await kamal({ roleId: await roleId(name) }));
      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ path: 'roleId', message: 'Role not available for sign-up' }]);
    }
    const closed = await Role.create({ name: 'Closed QA', permissionCodes: [], selfRegistration: true, isActive: false });
    expect((await register(await kamal({ roleId: String(closed._id) }))).status).toBe(400);
    expect(await User.countDocuments({ fullName: 'Kamal Perera', status: { $ne: 'PENDING' } })).toBe(0);
  });

  it('refuses unknown fields such as status or extra roles (mass assignment)', async () => {
    const res = await register({ ...(await kamal()), status: 'ACTIVE', roleIds: [await roleId('Admin')] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces password rules and a unique email (as a field error), and takes no department', async () => {
    expect((await register(await kamal({ password: 'short' }))).status).toBe(400);
    const dept = await Department.findOne({ name: 'Engineering' }).lean();
    expect((await register(await kamal({ departmentId: String(dept!._id) }))).status).toBe(400);
    const body = await kamal();
    expect((await register(body)).status).toBe(201);
    const dup = await register({ ...(await kamal()), email: body.email.toUpperCase() });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details).toEqual([{ path: 'email', message: 'This email is already registered' }]);
    // An employee ID is no longer accepted from the form (the server assigns it).
    expect((await register({ ...(await kamal()), employeeId: 'QA-1' })).status).toBe(400);
  });

  it('needs the app origin (CSRF) and is rate limited per address', async () => {
    const noOrigin = await request(app).post('/api/auth/register').send(await kamal());
    expect(noOrigin.status).toBe(403);
    const limitedApp = makeApp(makeDeps());
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await request(limitedApp).post('/api/auth/register').set('Origin', ORIGIN).send(await kamal({ password: 'short' }));
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 400)).toBe(true);
    expect(statuses[5]).toBe(429);
  });
});

const statusOf = (token: string) => request(app).post('/api/auth/register/status').set('Origin', ORIGIN).send({ token });

describe('Following your own sign-up (POST /api/auth/register/status)', () => {
  it('reports PENDING, then ACTIVE once approved, using only the private key', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const body = await kamal();
    const { statusToken } = (await register(body)).body;
    expect((await statusOf(statusToken)).body).toEqual({ status: 'PENDING' });

    const user = await User.findOne({ email: body.email }).select('+registrationTokenHash').lean();
    expect(user!.registrationTokenHash).toMatch(/^[a-f0-9]{64}$/); // stored hashed, never the key itself
    expect(user!.registrationTokenHash).not.toContain(statusToken);

    const qa = await Department.findOne({ name: 'Quality Assurance' }).lean();
    await send(admin, 'put', `/api/employees/${user!._id}`, { departmentId: String(qa!._id) });
    await send(admin, 'patch', `/api/employees/${user!._id}/status`, { status: 'ACTIVE' });
    expect((await statusOf(statusToken)).body).toEqual({ status: 'ACTIVE' });
  });

  it('reports INACTIVE after a rejection', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const body = await kamal();
    const { statusToken } = (await register(body)).body;
    const id = String((await User.findOne({ email: body.email }).lean())!._id);
    await send(admin, 'patch', `/api/employees/${id}/status`, { status: 'INACTIVE' });
    expect((await statusOf(statusToken)).body).toEqual({ status: 'INACTIVE' });
  });

  it('reveals nothing for unknown or malformed keys, and the key is never read from the URL', async () => {
    const unknown = await statusOf('A'.repeat(43));
    expect(unknown.status).toBe(404);
    expect(JSON.stringify(unknown.body)).not.toMatch(/email|name|PENDING|ACTIVE/);
    expect((await statusOf('short')).status).toBe(400);
    expect((await request(app).post('/api/auth/register/status').set('Origin', ORIGIN).send({ email: 'x@y.z' })).status).toBe(400);
    expect((await request(app).get('/api/auth/register/status?token=' + 'A'.repeat(43))).status).toBe(404);
    // Needs the app's origin like every other write-style call.
    expect((await request(app).post('/api/auth/register/status').send({ token: 'A'.repeat(43) })).status).toBe(403);
  });
});

describe('Telling administrators about a sign-up', () => {
  it('notifies every active employee manager, and nobody else', async () => {
    const admin = await createUser(deps, { roles: ['Admin'] });
    const tea = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
    const off = await createUser(deps, { roles: ['Admin'], status: 'INACTIVE' });
    const body = await kamal({ fullName: 'Ravindu Shashi' });
    await register(body);
    const mine = await Notification.find({ recipientId: admin.id, type: 'ACCOUNT_REGISTERED' }).lean();
    expect(mine.at(-1)).toMatchObject({ title: 'New account waiting for approval', body: expect.stringContaining('Ravindu Shashi') });
    expect(await Notification.countDocuments({ recipientId: { $in: [tea.id, off.id] }, type: 'ACCOUNT_REGISTERED' })).toBe(0);
    // The person's password never ends up in a notification.
    expect(JSON.stringify(mine)).not.toContain(body.password);
    const agent = await signIn(app, admin);
    const list = await agent.get('/api/notifications');
    expect(list.body.items[0]).toMatchObject({ type: 'ACCOUNT_REGISTERED' });
  });
});

describe('Approving or rejecting a sign-up', () => {
  it('lets an employee manager approve: the person can then sign in with their own password and role', async () => {
    const admin = await createUser(deps, { roles: ['Admin'] });
    const agent = await signIn(app, admin);
    const body = await kamal();
    await register(body);
    const pending = await agent.get('/api/employees').query({ status: 'PENDING', search: body.email });
    expect(pending.body.items).toEqual([expect.objectContaining({ email: body.email, status: 'PENDING', roles: [expect.objectContaining({ name: 'QA Engineer' })] })]);

    expect(pending.body.items[0].department).toBeNull();

    const id = pending.body.items[0].id;
    // No department yet: approval is refused until the administrator sets one.
    const early = await send(agent, 'patch', `/api/employees/${id}/status`, { status: 'ACTIVE' });
    expect(early.status).toBe(400);
    expect(early.body.error.details).toEqual([{ path: 'departmentId', message: 'Department required' }]);
    const qa = await Department.findOne({ name: 'Quality Assurance' }).lean();
    expect((await send(agent, 'put', `/api/employees/${id}`, { departmentId: String(qa!._id) })).status).toBe(200);

    const approve = await send(agent, 'patch', `/api/employees/${id}/status`, { status: 'ACTIVE' });
    expect(approve.status).toBe(200);
    expect(approve.body.department).toEqual({ id: String(qa!._id), name: 'Quality Assurance', nameI18n: { si: 'තත්ත්ව සහතිකය', ta: 'தர உறுதி' } });
    expect(await AuditLog.exists({ action: 'EMPLOYEE_APPROVED', targetId: id })).not.toBeNull();

    const login = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: body.email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.mustChangePassword).toBe(false);
    expect(login.body.permissions).toEqual(['CANCEL_OWN_REQUEST', 'CREATE_TEA_REQUEST', 'VIEW_OWN_REQUESTS']);
  });

  it('rejecting keeps the record (inactive) and the person still cannot sign in', async () => {
    const admin = await createUser(deps, { roles: ['Admin'] });
    const agent = await signIn(app, admin);
    const body = await kamal();
    await register(body);
    const id = String((await User.findOne({ email: body.email }).lean())!._id);
    expect((await send(agent, 'patch', `/api/employees/${id}/status`, { status: 'INACTIVE' })).status).toBe(200);
    expect(await AuditLog.exists({ action: 'EMPLOYEE_REJECTED', targetId: id })).not.toBeNull();
    const login = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: body.email, password: PASSWORD });
    expect(login.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('never lets anyone put an account back into PENDING', async () => {
    const admin = await createUser(deps, { roles: ['Admin'] });
    const other = await createUser(deps);
    const res = await send(await signIn(app, admin), 'patch', `/api/employees/${other.id}/status`, { status: 'PENDING' });
    expect(res.status).toBe(400);
  });

  it('only role managers can open a role for sign-up', async () => {
    const id = await roleId('Business Analyst');
    const employee = await signIn(app, await createUser(deps, { roles: ['QA Engineer'] }));
    expect((await send(employee, 'put', `/api/roles/${id}`, { selfRegistration: false })).status).toBe(403);
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const res = await send(admin, 'put', `/api/roles/${id}`, { selfRegistration: false });
    expect(res.status).toBe(200);
    expect(res.body.selfRegistration).toBe(false);
    const options = await request(app).get('/api/auth/register/options');
    expect(options.body.roles.map((r: { name: string }) => r.name)).not.toContain('Business Analyst');
  });
});
