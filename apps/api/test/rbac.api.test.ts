import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { AuditLog, Department, Role, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { countActiveAdmins } from '../src/services/rbac.js';
import { type Agent, createUser, makeApp, makeDeps, roleId, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

let admin: Agent;
let adminId: string;
let engineeringId: string;

beforeAll(async () => {
  await seedDatabase(silentLogger);
  const a = await createUser(deps, { roles: ['Admin'] });
  adminId = a.id;
  admin = await signIn(app, a);
  engineeringId = String((await Department.findOne({ name: 'Engineering' }).lean())!._id);
});

const newEmployee = (n: string, extra: Record<string, unknown> = {}) => ({
  employeeId: `E-${n}`,
  fullName: `Employee ${n}`,
  email: `employee.${n}@example.com`,
  departmentId: engineeringId,
  ...extra,
});

describe('access control for ordinary employees', () => {
  it('an employee cannot reach any admin endpoint', async () => {
    const emp = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
    for (const url of ['/api/employees', '/api/roles', '/api/permissions', `/api/employees/${adminId}`]) {
      const res = await emp.get(url);
      expect(res.status, url).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect((await send(emp, 'post', '/api/roles', { name: 'Hacker' })).status).toBe(403);
    expect((await send(emp, 'put', `/api/employees/${adminId}/roles`, { roleIds: [] })).status).toBe(403);
    expect((await send(emp, 'post', '/api/departments', { name: 'X' })).status).toBe(403);
  });

  it('any employee can list active departments, but not inactive ones', async () => {
    await Department.create({ name: 'Closed Dept', isActive: false });
    const emp = await signIn(app, await createUser(deps, { roles: ['QA Engineer'] }));
    const res = await emp.get('/api/departments?includeInactive=true');
    expect(res.status).toBe(200);
    expect(res.body.map((d: { name: string }) => d.name)).not.toContain('Closed Dept');
    const adminView = await admin.get('/api/departments?includeInactive=true');
    expect(adminView.body.map((d: { name: string }) => d.name)).toContain('Closed Dept');
  });
});

describe('employee administration', () => {
  it('creates an employee with a one-time temporary password', async () => {
    const res = await send(admin, 'post', '/api/employees', newEmployee('100', { roleIds: [await roleId('QA Engineer')] }));
    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toHaveLength(24);
    expect(res.body.employee).toMatchObject({ email: 'employee.100@example.com', status: 'ACTIVE', mustChangePassword: true });
    expect(res.body.employee.roles).toEqual([expect.objectContaining({ name: 'QA Engineer' })]);
    expect(JSON.stringify(res.body.employee)).not.toMatch(/passwordHash|argon2/);

    const me = await (await signIn(app, { email: 'employee.100@example.com', password: res.body.temporaryPassword })).get('/api/auth/me');
    expect(me.body.mustChangePassword).toBe(true);
    expect(await AuditLog.exists({ action: 'EMPLOYEE_CREATED' })).toBeTruthy();
  });

  it('assigns an employee ID when none is given, and keeps one that is', async () => {
    const { employeeId: _omit, ...withoutId } = newEmployee('105');
    void _omit;
    const auto = await send(admin, 'post', '/api/employees', withoutId).expect(201);
    expect(auto.body.employee.employeeId).toMatch(/^EMP-[0-9A-F]{8}$/);
    const audited = await AuditLog.findOne({ action: 'EMPLOYEE_CREATED', targetId: auto.body.employee.id }).lean();
    expect(audited?.changes).toMatchObject({ employeeId: auto.body.employee.employeeId });

    const given = await send(admin, 'post', '/api/employees', newEmployee('106')).expect(201);
    expect(given.body.employee.employeeId).toBe(newEmployee('106').employeeId);
    expect((await send(admin, 'post', '/api/employees', { ...withoutId, email: 'x.105@example.com', employeeId: '' })).status).toBe(400);
  });

  it('rejects duplicates, inactive departments, unknown roles and unknown fields', async () => {
    await send(admin, 'post', '/api/employees', newEmployee('101')).expect(201);
    expect((await send(admin, 'post', '/api/employees', newEmployee('101b', { email: 'EMPLOYEE.101@example.com' }))).status).toBe(409);
    const closed = await Department.create({ name: 'Closed 2', isActive: false });
    expect((await send(admin, 'post', '/api/employees', newEmployee('102', { departmentId: String(closed._id) }))).status).toBe(400);
    expect((await send(admin, 'post', '/api/employees', newEmployee('103', { roleIds: ['0123456789abcdef01234567'] }))).status).toBe(400);
    expect((await send(admin, 'post', '/api/employees', newEmployee('104', { status: 'ACTIVE' }))).status).toBe(400);
    expect((await admin.get('/api/employees/not-an-id')).status).toBe(400);
    expect((await admin.get('/api/employees/0123456789abcdef01234567')).status).toBe(404);
  });

  it('searches safely and paginates', async () => {
    for (const n of ['200', '201', '202']) await send(admin, 'post', '/api/employees', newEmployee(n)).expect(201);
    const res = await admin.get('/api/employees?search=employee.20&pageSize=2&sort=fullName');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(res.body.items).toHaveLength(2);
    // Regex metacharacters are treated literally (no ReDoS / match-all).
    const meta = await admin.get(`/api/employees?search=${encodeURIComponent('.*')}`);
    expect(meta.status).toBe(200);
    expect(meta.body.total).toBe(0);
    expect((await admin.get('/api/employees?sort=passwordHash')).status).toBe(400);
    expect((await admin.get('/api/employees?pageSize=1000')).status).toBe(400);
    expect((await admin.get('/api/employees?unknown=1')).status).toBe(400);
  });

  it('updates, deactivates (killing sessions), reactivates and resets passwords', async () => {
    const u = await createUser(deps, { roles: ['Graphic Designer'] });
    const userAgent = await signIn(app, u);

    const upd = await send(admin, 'put', `/api/employees/${u.id}`, { fullName: 'Renamed Person', jobTitle: 'Designer' });
    expect(upd.body).toMatchObject({ fullName: 'Renamed Person', jobTitle: 'Designer' });

    await send(admin, 'patch', `/api/employees/${u.id}/status`, { status: 'INACTIVE' }).expect(200);
    expect((await userAgent.get('/api/auth/me')).status).toBe(401);
    expect((await request(app).post('/api/auth/login').set('Origin', 'http://localhost:3000').send({ email: u.email, password: u.password })).status).toBe(403);

    await send(admin, 'patch', `/api/employees/${u.id}/status`, { status: 'ACTIVE' }).expect(200);
    const reset = await send(admin, 'post', `/api/employees/${u.id}/reset-password`);
    expect(reset.status).toBe(200);
    expect((await request(app).post('/api/auth/login').set('Origin', 'http://localhost:3000').send({ email: u.email, password: u.password })).status).toBe(401);
    await signIn(app, { email: u.email, password: reset.body.temporaryPassword });
  });

  it('nobody can change their own status or roles', async () => {
    expect((await send(admin, 'patch', `/api/employees/${adminId}/status`, { status: 'INACTIVE' })).status).toBe(403);
    expect((await send(admin, 'put', `/api/employees/${adminId}/roles`, { roleIds: [] })).status).toBe(403);
    expect((await send(admin, 'post', `/api/employees/${adminId}/reset-password`)).status).toBe(403);
  });
});

describe('dynamic roles (no code change needed)', () => {
  it('a new role works immediately for the users who receive it', async () => {
    const created = await send(admin, 'post', '/api/roles', {
      name: 'Night Tea Maker',
      description: 'Evening shift',
      permissionCodes: ['MANAGE_TEA_REQUESTS', 'ACCEPT_TEA_REQUEST'],
    });
    expect(created.status).toBe(201);

    const u = await createUser(deps, { roles: ['Software Engineer'] });
    const agent = await signIn(app, u);
    expect((await agent.get('/api/auth/me')).body.permissions).not.toContain('ACCEPT_TEA_REQUEST');

    await send(admin, 'put', `/api/employees/${u.id}/roles`, { roleIds: [await roleId('Software Engineer'), created.body.id] }).expect(200);
    const me = (await agent.get('/api/auth/me')).body;
    expect(me.permissions).toEqual(expect.arrayContaining(['ACCEPT_TEA_REQUEST', 'CREATE_TEA_REQUEST', 'MANAGE_TEA_REQUESTS']));

    // Granting an admin permission to the role opens the matching endpoint for its holders at once.
    await send(admin, 'put', `/api/roles/${created.body.id}/permissions`, {
      permissionCodes: ['MANAGE_TEA_REQUESTS', 'ACCEPT_TEA_REQUEST', 'MANAGE_DEPARTMENTS'],
    }).expect(200);
    expect((await send(agent, 'post', '/api/departments', { name: 'Night Shift' })).status).toBe(201);

    // Deactivating the role removes its permissions immediately.
    await send(admin, 'put', `/api/roles/${created.body.id}`, { isActive: false }).expect(200);
    expect((await send(agent, 'post', '/api/departments', { name: 'Night Shift 2' })).status).toBe(403);

    const holders = await admin.get(`/api/roles/${created.body.id}/users`);
    expect(holders.body.items.map((e: { id: string }) => e.id)).toEqual([u.id]);
  });

  it('role names are unique case-insensitively and permission codes must exist', async () => {
    expect((await send(admin, 'post', '/api/roles', { name: 'qa engineer' })).status).toBe(409);
    expect((await send(admin, 'post', '/api/roles', { name: 'Ghost', permissionCodes: ['DO_ANYTHING'] })).status).toBe(400);
  });

  it('a role can be deleted only when nobody holds it', async () => {
    expect((await send(admin, 'delete', `/api/roles/${await roleId('QA Engineer')}`)).status).toBe(409);
    const temp = await send(admin, 'post', '/api/roles', { name: 'Temporary Role' });
    await send(admin, 'delete', `/api/roles/${temp.body.id}`).expect(204);
    expect(await Role.exists({ name: 'Temporary Role' })).toBeNull();
  });

  it('lists the permission catalog and lets descriptions be edited', async () => {
    const list = await admin.get('/api/permissions');
    expect(list.body).toHaveLength(16);
    // Each privilege carries a plain-English title for screens; the code is only an identifier.
    expect(list.body.find((p: { code: string }) => p.code === 'VIEW_REPORTS')).toMatchObject({ title: 'View reports and dashboards' });
    const res = await send(admin, 'patch', '/api/permissions/VIEW_REPORTS', { description: 'See the dashboards' });
    expect(res.body.description).toBe('See the dashboards');
    expect((await send(admin, 'patch', '/api/permissions/NOT_REAL', { description: 'x' })).status).toBe(400);
  });
});

describe('privilege escalation is blocked', () => {
  let hr: Agent;
  let hrId: string;

  beforeAll(async () => {
    const role = await Role.create({
      name: 'People Ops',
      permissionCodes: ['MANAGE_EMPLOYEES', 'MANAGE_ROLES', 'MANAGE_PERMISSIONS', 'CREATE_TEA_REQUEST'],
    });
    const u = await createUser(deps, { roles: [role.name] });
    hrId = u.id;
    hr = await signIn(app, u);
  });

  it('cannot create a role with permissions it does not hold', async () => {
    const res = await send(hr, 'post', '/api/roles', { name: 'Auditors', permissionCodes: ['VIEW_AUDIT_LOGS'] });
    expect(res.status).toBe(403);
    expect((await send(hr, 'post', '/api/roles', { name: 'Tea Drinkers', permissionCodes: ['CREATE_TEA_REQUEST'] })).status).toBe(201);
  });

  it('cannot hand out the Admin role or add missing permissions to its own role', async () => {
    const u = await createUser(deps, { roles: ['QA Engineer'] });
    expect((await send(hr, 'put', `/api/employees/${u.id}/roles`, { roleIds: [await roleId('Admin')] })).status).toBe(403);
    expect((await send(hr, 'post', '/api/employees', newEmployee('300', { roleIds: [await roleId('Admin')] }))).status).toBe(403);
    const own = await roleId('People Ops');
    const res = await send(hr, 'put', `/api/roles/${own}/permissions`, {
      permissionCodes: ['MANAGE_EMPLOYEES', 'MANAGE_ROLES', 'MANAGE_PERMISSIONS', 'CREATE_TEA_REQUEST', 'MANAGE_SYSTEM_SETTINGS'],
    });
    expect(res.status).toBe(403);
    // The message names the privilege in plain English, not by its internal code.
    expect(res.body.error.message).toContain('Change system settings');
    expect(res.body.error.message).not.toMatch(/[A-Z]{2,}_[A-Z]/);
  });

  it('cannot manage users or roles more powerful than itself', async () => {
    expect((await send(hr, 'patch', `/api/employees/${adminId}/status`, { status: 'INACTIVE' })).status).toBe(403);
    expect((await send(hr, 'post', `/api/employees/${adminId}/reset-password`)).status).toBe(403);
    expect((await send(hr, 'put', `/api/employees/${adminId}`, { fullName: 'Pwned' })).status).toBe(403);
    expect((await send(hr, 'put', `/api/roles/${await roleId('Admin')}`, { isActive: false })).status).toBe(403);
    expect((await User.findById(adminId).lean())!.status).toBe('ACTIVE');
  });

  it('cannot elevate itself', async () => {
    expect((await send(hr, 'put', `/api/employees/${hrId}/roles`, { roleIds: [await roleId('Admin')] })).status).toBe(403);
  });
});

describe('last administrator protection', () => {
  it('refuses to deactivate the Admin role or strip its core permissions when it would leave no admin', async () => {
    // Make the main admin the only one. (Anyone holding all ADMIN_CORE permissions counts, including
    // the "People Ops" role above, so every other user is deactivated.)
    await User.updateMany({ _id: { $ne: adminId } }, { $set: { status: 'INACTIVE' } });
    expect(await countActiveAdmins()).toBe(1);
    const adminRole = await roleId('Admin');

    const deactivate = await send(admin, 'put', `/api/roles/${adminRole}`, { isActive: false });
    expect(deactivate.status).toBe(409);
    expect(deactivate.body.error.code).toBe('LAST_ADMIN');

    const strip = await send(admin, 'put', `/api/roles/${adminRole}/permissions`, { permissionCodes: ['VIEW_REPORTS'] });
    expect(strip.status).toBe(409);

    // The transaction rolled back: nothing changed, and no audit entry claims it did.
    const role = await Role.findById(adminRole).lean();
    expect(role!.isActive).toBe(true);
    expect(role!.permissionCodes).toContain('MANAGE_ROLES');
    expect(await AuditLog.exists({ action: 'ROLE_UPDATED', targetId: adminRole, 'changes.isActive.to': false })).toBeNull();
  });

  it('two admins removing each other concurrently cannot both succeed (no write skew)', async () => {
    const a = await createUser(deps, { roles: ['Admin'] });
    const b = await createUser(deps, { roles: ['Admin'] });
    // Leave exactly these two as administrators.
    await User.updateMany({ _id: { $nin: [a.id, b.id] } }, { $set: { status: 'INACTIVE' } });
    expect(await countActiveAdmins()).toBe(2);
    try {
    const [agentA, agentB] = await Promise.all([signIn(app, a), signIn(app, b)]);
    const qa = await roleId('QA Engineer');
    const results = await Promise.all([
      send(agentA, 'put', `/api/employees/${b.id}/roles`, { roleIds: [qa] }),
      send(agentB, 'put', `/api/employees/${a.id}/roles`, { roleIds: [qa] }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).not.toEqual([200, 200]);
    expect(await countActiveAdmins()).toBeGreaterThanOrEqual(1);
    } finally {
      await User.updateOne({ _id: adminId }, { $set: { status: 'ACTIVE' } });
    }
  });
});

describe('OpenAPI', () => {
  it('describes every route with its permissions, and requires a session', async () => {
    expect((await request(app).get('/api/openapi.json')).status).toBe(401);
    const doc = (await admin.get('/api/openapi.json')).body;
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths['/api/auth/login'].post.security).toEqual([]);
    expect(doc.paths['/api/roles/{id}/permissions'].put['x-permissions-all']).toEqual(['MANAGE_PERMISSIONS']);
    expect(doc.paths['/api/employees'].post.requestBody).toBeDefined();
    expect(Object.keys(doc.paths).length).toBeGreaterThanOrEqual(15);
  });
});
