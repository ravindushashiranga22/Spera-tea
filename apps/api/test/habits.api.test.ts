import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { Department, GLOBAL_SETTINGS_ID, HabitNudge, Notification, Setting, TeaItem, TeaRequest, User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { runHabitNudgeCheck } from '../src/services/habits.js';
import { type Agent, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { futureMonday, plusDays, useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

// Colombo is UTC+05:30 all year. Monday 14 December 2026.
const at = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);
const MONDAY = futureMonday();
const item: Record<string, string> = {};
let admin: Agent;
let requestNo = 900_000;

/** Writes a past order straight into the database, with the creation time we want. */
async function pastOrder(userId: string, when: Date, name = 'Plain Tea', status = 'DELIVERED', quantity = 1) {
  const dept = (await Department.findOne({ name: 'Engineering' }).lean())!;
  requestNo += 1;
  await TeaRequest.collection.insertOne({
    requestNo,
    requestedBy: new Types.ObjectId(userId),
    requester: { fullName: 'Habit Tester', employeeId: 'H-1', departmentId: dept._id, departmentName: dept.name },
    items: [{ teaItemId: new Types.ObjectId(item[name]), name, quantity }],
    status,
    statusHistory: [{ from: null, to: 'PENDING', by: new Types.ObjectId(userId), at: when }],
    createdAt: when,
    updatedAt: when,
  });
}

/** A person who had Plain Tea at about 08:00 on the last three weekdays. */
async function regular(opts: { language?: 'en' | 'si' | 'ta' } = {}) {
  const user = await createUser(deps, { roles: ['Software Engineer'] });
  if (opts.language) await User.updateOne({ _id: user.id }, { $set: { preferredLanguage: opts.language } });
  await pastOrder(user.id, at(plusDays(MONDAY, -5), '07:55'));
  await pastOrder(user.id, at(plusDays(MONDAY, -4), '08:00'));
  await pastOrder(user.id, at(plusDays(MONDAY, -3), '08:05'));
  return { ...user, agent: await signIn(app, user) };
}

const check = (day: string, time: string) => runHabitNudgeCheck(at(day, time), silentLogger);
const nudgesOf = (userId: string) => HabitNudge.find({ userId }).lean();

beforeAll(async () => {
  // Freeze the clock at Monday 08:20 so "today" is the same for the check and for the REST calls.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(MONDAY, '08:20'));
  await seedDatabase(silentLogger);
  for (const t of await TeaItem.find().lean()) item[t.name] = String(t._id);
  admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  vi.setSystemTime(at(MONDAY, '08:20'));
  await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $unset: { habitNudgesEnabled: 1, officeTimeZone: 1, officeWeekdaysOnly: 1, officeStartHour: 1, officeEndHour: 1 } });
  await TeaItem.updateMany({}, { $set: { isActive: true, isAvailable: true } });
});

describe('the scheduled check', () => {
  it('suggests the usual drink once, 15 minutes after its usual time, in the person\'s language', async () => {
    const u = await regular({ language: 'si' });
    expect((await check(MONDAY, '08:10')).sent).toBe(0); // only 10 minutes late
    const first = await check(MONDAY, '08:20');
    expect(first.sent).toBeGreaterThanOrEqual(1);
    const nudges = await nudgesOf(u.id);
    expect(nudges).toHaveLength(1);
    expect(nudges[0]).toMatchObject({ day: MONDAY, minuteOfDay: 8 * 60, status: 'SENT', pattern: 'WEEKDAYS', suggestion: { name: 'Plain Tea', quantity: 1 } });

    const notes = await Notification.find({ recipientId: u.id, type: 'HABIT_NUDGE' }).lean();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.body).toContain('08:00');
    expect(notes[0]!.title).toMatch(/[඀-෿]/); // Sinhala script

    // Later checks the same day never repeat it.
    await check(MONDAY, '08:25');
    await check(MONDAY, '08:40');
    expect(await nudgesOf(u.id)).toHaveLength(1);
    expect(await Notification.countDocuments({ recipientId: u.id, type: 'HABIT_NUDGE' })).toBe(1);
  });

  it('does not suggest a drink the person already ordered (or swapped) this morning', async () => {
    const u = await regular();
    await pastOrder(u.id, at(MONDAY, '07:40'), 'Milk Tea', 'PENDING'); // something else, 20 min early
    await check(MONDAY, '08:20');
    expect(await nudgesOf(u.id)).toHaveLength(0);
  });

  it('stays quiet when too late, at weekends, outside office hours, switched off, or opted out', async () => {
    const late = await regular();
    await check(MONDAY, '08:46');
    expect(await nudgesOf(late.id)).toHaveLength(0);

    const weekend = await regular();
    await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $set: { officeWeekdaysOnly: false } });
    expect((await check(plusDays(MONDAY, -2), '08:20')).sent).toBe(0); // the habit itself is weekdays-only
    expect(await nudgesOf(weekend.id)).toHaveLength(0);

    await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $set: { officeWeekdaysOnly: true, officeStartHour: 9 } });
    expect(await check(MONDAY, '08:20')).toMatchObject({ skipped: 'OUTSIDE_OFFICE_HOURS' });

    await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $set: { officeStartHour: 7, habitNudgesEnabled: false } });
    expect(await check(MONDAY, '08:20')).toMatchObject({ skipped: 'DISABLED' });

    await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $set: { habitNudgesEnabled: true } });
    const optedOut = await regular();
    expect((await send(optedOut.agent, 'put', '/api/habits/preferences', { enabled: false })).body).toMatchObject({ enabled: false });
    await check(MONDAY, '08:20');
    expect(await nudgesOf(optedOut.id)).toHaveLength(0);
  });

  it('skips people who can no longer order and drinks taken off the menu', async () => {
    const lost = await regular();
    await User.updateOne({ _id: lost.id }, { $set: { roleIds: [] } });
    const withdrawn = await regular();
    await TeaItem.updateOne({ _id: item['Plain Tea'] }, { $set: { isActive: false } });
    await check(MONDAY, '08:20');
    expect(await nudgesOf(lost.id)).toHaveLength(0);
    expect(await nudgesOf(withdrawn.id)).toHaveLength(0);
  });
});

describe('the suggestion card', () => {
  it('lists today\'s suggestion and explains the habit behind it', async () => {
    const u = await regular();
    await check(MONDAY, '08:20');
    const list = await u.agent.get('/api/habits/nudges');
    expect(list.status).toBe(200);
    expect(list.body).toEqual([expect.objectContaining({ status: 'SENT', minuteOfDay: 480, suggestion: expect.objectContaining({ teaItemId: item['Plain Tea'], quantity: 1 }) })]);
    const mine = await u.agent.get('/api/habits/me');
    expect(mine.body).toMatchObject({ enabled: true, officeEnabled: true, habits: [expect.objectContaining({ minuteOfDay: 480, days: 3 })] });
  });

  it('confirms with a different drink, quantity and note, through the normal order rules', async () => {
    const u = await regular();
    await check(MONDAY, '08:20');
    const [nudge] = (await u.agent.get('/api/habits/nudges')).body;
    const res = await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/confirm`, {
      items: [{ teaItemId: item['Milk Tea'], quantity: 2 }],
      instructions: 'Less sugar',
    });
    expect(res.status).toBe(201);
    expect(res.body.nudge).toMatchObject({ status: 'ORDERED', requestId: res.body.request.id });
    expect(res.body.request).toMatchObject({ status: 'PENDING', items: [expect.objectContaining({ name: 'Milk Tea', quantity: 2 })], instructions: 'Less sugar' });
    // It is an ordinary request: the tea shop sees it in the queue like any other.
    expect(await TeaRequest.countDocuments({ _id: res.body.request.id, status: 'PENDING' })).toBe(1);
    // A second click cannot order twice.
    const again = await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/confirm`, { items: [{ teaItemId: item['Milk Tea'], quantity: 2 }] });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NUDGE_CLOSED');
    expect((await u.agent.get('/api/habits/nudges')).body).toEqual([]);
  });

  it('reopens the suggestion when the order is refused, so the person can pick something else', async () => {
    const u = await regular();
    await check(MONDAY, '08:20');
    const [nudge] = (await u.agent.get('/api/habits/nudges')).body;
    await TeaItem.updateOne({ _id: item['Plain Tea'] }, { $set: { isAvailable: false } });
    const refused = await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/confirm`, { items: [{ teaItemId: item['Plain Tea'], quantity: 1 }] });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('ITEM_UNAVAILABLE');
    expect((await HabitNudge.findById(nudge.id).lean())!.status).toBe('SENT');
    const swapped = await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/confirm`, { items: [{ teaItemId: item['Milk Tea'], quantity: 1 }] });
    expect(swapped.status).toBe(201);
  });

  it('"Not today" closes it without ordering; nobody else can touch it', async () => {
    const u = await regular();
    const stranger = await regular();
    await check(MONDAY, '08:20');
    const [nudge] = (await u.agent.get('/api/habits/nudges')).body;
    expect((await send(stranger.agent, 'post', `/api/habits/nudges/${nudge.id}/dismiss`)).status).toBe(404);
    expect((await send(stranger.agent, 'post', `/api/habits/nudges/${nudge.id}/confirm`, { items: [{ teaItemId: item['Milk Tea'], quantity: 1 }] })).status).toBe(404);
    const before = await TeaRequest.countDocuments({ requestedBy: u.id });
    const res = await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/dismiss`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DISMISSED');
    expect((await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/dismiss`)).status).toBe(200); // idempotent
    expect((await send(u.agent, 'post', `/api/habits/nudges/${nudge.id}/confirm`, { items: [{ teaItemId: item['Milk Tea'], quantity: 1 }] })).body.error.code).toBe('NUDGE_CLOSED');
    expect(await TeaRequest.countDocuments({ requestedBy: u.id })).toBe(before);
    expect((await u.agent.get('/api/habits/nudges')).body).toEqual([]);
  });

  it('hides the suggestion once the person orders from the normal menu instead', async () => {
    const u = await regular();
    await check(MONDAY, '08:20');
    vi.setSystemTime(at(MONDAY, '08:22'));
    expect((await send(u.agent, 'post', '/api/tea-requests', { items: [{ teaItemId: item['Milk Tea'], quantity: 1 }] })).status).toBe(201);
    expect((await u.agent.get('/api/habits/nudges')).body).toEqual([]);
  });

  it('needs the ordering privilege', async () => {
    const nobody = await signIn(app, await createUser(deps, { roles: [] }));
    expect((await nobody.get('/api/habits/nudges')).status).toBe(403);
    expect((await send(nobody, 'put', '/api/habits/preferences', { enabled: false })).status).toBe(403);
  });
});

describe('office settings', () => {
  it('admins set the time zone and hours; nonsense is refused', async () => {
    const ok = await send(admin, 'put', '/api/settings', { officeTimeZone: 'Asia/Kolkata', officeStartHour: 8, officeEndHour: 17, officeWeekdaysOnly: false, habitNudgesEnabled: false });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ officeTimeZone: 'Asia/Kolkata', officeStartHour: 8, officeEndHour: 17, officeWeekdaysOnly: false, habitNudgesEnabled: false });
    expect((await send(admin, 'put', '/api/settings', { officeTimeZone: 'Mars/Olympus' })).status).toBe(400);
    expect((await send(admin, 'put', '/api/settings', { officeStartHour: 17 })).status).toBe(400); // not before the end
    expect((await send(admin, 'put', '/api/settings', { officeEndHour: 25 })).status).toBe(400);
  });

  it('settings saved before this feature read as the defaults', async () => {
    const res = await admin.get('/api/settings');
    expect(res.body).toMatchObject({ habitNudgesEnabled: true, officeTimeZone: 'Asia/Colombo', officeWeekdaysOnly: true, officeStartHour: 7, officeEndHour: 18 });
  });
});
