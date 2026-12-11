import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { Notification, TeaItem, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { ORIGIN, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

beforeAll(async () => {
  await seedDatabase(silentLogger);
});

const setLanguage = async (agent: Awaited<ReturnType<typeof signIn>>, preferredLanguage: unknown) =>
  send(agent, 'put', '/api/auth/me/preferences', { preferredLanguage });

describe('PUT /api/auth/me/preferences', () => {
  it('defaults to English, then stores and returns the chosen language', async () => {
    const u = await createUser(deps);
    const agent = await signIn(app, u);
    expect((await agent.get('/api/auth/me')).body.preferredLanguage).toBe('en');

    const res = await setLanguage(agent, 'si');
    expect(res.status).toBe(200);
    expect(res.body.preferredLanguage).toBe('si');
    expect((await User.findById(u.id).lean())!.preferredLanguage).toBe('si');
    expect((await agent.get('/api/auth/me')).body.preferredLanguage).toBe('si');
  });

  it.each([['fr'], [''], [null], [{ $ne: 'en' }]])('rejects %j', async (value) => {
    const u = await createUser(deps);
    const agent = await signIn(app, u);
    const res = await setLanguage(agent, value);
    expect(res.status).toBe(400);
    expect((await User.findById(u.id).lean())!.preferredLanguage).toBe('en');
  });

  it('works while a password change is still required', async () => {
    const u = await createUser(deps, { mustChangePassword: true });
    const agent = await signIn(app, u);
    expect((await setLanguage(agent, 'ta')).status).toBe(200);
  });

  it('needs a session', async () => {
    const res = await request(app).put('/api/auth/me/preferences').set('Origin', ORIGIN).send({ preferredLanguage: 'si' });
    expect(res.status).toBe(401);
  });
});

describe('localized menu items and notifications', () => {
  it('stores Sinhala/Tamil names and rejects other languages', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const created = await send(admin, 'post', '/api/tea-items', {
      name: 'Ginger Tea',
      description: 'Tea with ginger.',
      nameI18n: { si: 'ඉඟුරු තේ', ta: 'இஞ்சி தேநீர்' },
      descriptionI18n: { si: 'ඉඟුරු සමඟ තේ.' },
      maxQuantityPerRequest: 3,
      sortOrder: 60,
    });
    expect(created.status).toBe(201);
    expect(created.body.nameI18n).toEqual({ si: 'ඉඟුරු තේ', ta: 'இஞ்சி தேநீர்' });
    expect(created.body.name).toBe('Ginger Tea');

    const bad = await send(admin, 'put', `/api/tea-items/${created.body.id}`, { nameI18n: { fr: 'Thé au gingembre' } });
    expect(bad.status).toBe(400);
  });

  it('stores department translations and returns them on employees', async () => {
    const admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
    const dept = await send(admin, 'post', '/api/departments', { name: 'Finance', nameI18n: { si: 'මූල්‍ය', ta: 'நிதி' } });
    expect(dept.status).toBe(201);
    expect(dept.body.nameI18n).toEqual({ si: 'මූල්‍ය', ta: 'நிதி' });
    const cleared = await send(admin, 'put', `/api/departments/${dept.body.id}`, { nameI18n: { si: '', ta: 'நிதி' } });
    expect(cleared.body.nameI18n).toEqual({ ta: 'நிதி' });
    const list = await admin.get('/api/employees?pageSize=100');
    const someone = (list.body.items as { department: { nameI18n?: unknown } | null }[]).find((e) => e.department);
    expect(someone!.department!.nameI18n).toEqual({ si: 'ඉංජිනේරු', ta: 'பொறியியல்' });
  });

  it('writes each notification in its recipient’s language', async () => {
    const maker = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
    const makerAgent = await signIn(app, maker);
    await setLanguage(makerAgent, 'si');
    const emp = await createUser(deps, { roles: ['Software Engineer'] });
    const empAgent = await signIn(app, emp);
    await setLanguage(empAgent, 'ta');

    const plainTea = String((await TeaItem.findOne({ name: 'Plain Tea' }).lean())!._id);
    const placed = await send(empAgent, 'post', '/api/tea-requests', { items: [{ teaItemId: plainTea, quantity: 1 }] });
    expect(placed.status).toBe(201);
    const no = placed.body.requestNo as number;

    const toMaker = await Notification.findOne({ recipientId: maker.id }).lean();
    expect(toMaker!.title).toBe(`නව ඉල්ලීමක් #${no}`);
    expect(toMaker!.body).toContain('සාමාන්‍ය තේ');

    const accepted = await send(makerAgent, 'patch', `/api/tea-requests/${placed.body.id}/status`, { status: 'ACCEPTED', expectedStatus: 'PENDING' });
    expect(accepted.status).toBe(200);
    const toEmployee = await Notification.findOne({ recipientId: emp.id }).lean();
    expect(toEmployee!.title).toBe(`கோரிக்கை #${no} ஏற்கப்பட்டது`);
    expect(toEmployee!.body).toContain('வெறும் தேநீர்');
  });

  it('falls back to English when no translation exists', async () => {
    const maker = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
    await setLanguage(await signIn(app, maker), 'ta');
    const item = await TeaItem.create({ name: 'Lemon Tea', description: '', maxQuantityPerRequest: 2, sortOrder: 70 });
    const emp = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
    expect((await send(emp, 'post', '/api/tea-requests', { items: [{ teaItemId: String(item._id), quantity: 1 }] })).status).toBe(201);
    const note = await Notification.findOne({ recipientId: maker.id }).sort({ createdAt: -1 }).lean();
    expect(note!.body).toContain('Lemon Tea');
  });
});
