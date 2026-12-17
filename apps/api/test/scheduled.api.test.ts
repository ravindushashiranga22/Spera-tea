import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { officeDateTime, scheduleProblem, scheduleState } from '@spera-tea/shared';
import { silentLogger } from '../src/lib/logger.js';
import { GLOBAL_SETTINGS_ID, Notification, Setting, TeaItem, TeaRequest } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { runDueReminderCheck } from '../src/services/dueReminders.js';
import { type Agent, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { futureMonday, plusDays, useTestDatabase } from './helpers.js';

useTestDatabase();
const deps = makeDeps();
const app = makeApp(deps);

// Colombo is UTC+05:30 all year. A Monday a week or more ahead (see futureMonday).
const DAY = futureMonday();
const at = (time: string, day = DAY) => new Date(`${day}T${time}:00+05:30`);
const OFFICE = { timeZone: 'Asia/Colombo', startHour: 7, endHour: 18 };
let plainTea: string;
let milkTea: string;
let maker: Agent;
let makerId: string;

const employee = async () => {
  const u = await createUser(deps, { roles: ['Software Engineer'] });
  return { ...u, agent: await signIn(app, u) };
};
const order = (agent: Agent, extra: Record<string, unknown> = {}, teaItemId = plainTea) =>
  send(agent, 'post', '/api/tea-requests', { items: [{ teaItemId, quantity: 1 }], ...extra });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at('08:00'));
  await seedDatabase(silentLogger);
  plainTea = String((await TeaItem.findOne({ name: 'Plain Tea' }).lean())!._id);
  milkTea = String((await TeaItem.findOne({ name: 'Milk Tea' }).lean())!._id);
  const m = await createUser(deps, { roles: ['Tea Maker / Shop Operator'] });
  makerId = m.id;
  maker = await signIn(app, m);
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  vi.setSystemTime(at('08:00'));
  await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $unset: { officeTimeZone: 1, officeStartHour: 1, officeEndHour: 1 } });
});

describe('time rules (shared by browser and server)', () => {
  it('turns an office-local time into the right instant', () => {
    expect(officeDateTime('2026-12-14', 9 * 60, 'Asia/Colombo').toISOString()).toBe('2026-12-14T03:30:00.000Z'); // no sign-in: a fixed date is fine
    expect(officeDateTime('2026-07-01', 9 * 60, 'Europe/London').toISOString()).toBe('2026-07-01T08:00:00.000Z'); // summer time
  });

  it('accepts later today in office hours and explains everything else', () => {
    const now = at('08:00');
    expect(scheduleProblem(at('09:00'), now, OFFICE)).toBeNull();
    expect(scheduleProblem(at('18:00'), now, OFFICE)).toBeNull();
    expect(scheduleProblem(at('08:05'), now, OFFICE)).toBe('TOO_SOON');
    expect(scheduleProblem(at('07:30'), now, OFFICE)).toBe('TOO_SOON');
    expect(scheduleProblem(at('18:30'), now, OFFICE)).toBe('OUTSIDE_HOURS');
    expect(scheduleProblem(at('09:00', plusDays(DAY, 1)), now, OFFICE)).toBe('NOT_TODAY');
  });

  it('says how close a timed order is', () => {
    const now = at('08:50');
    expect(scheduleState(at('09:30'), now)).toBe('UPCOMING');
    expect(scheduleState(at('09:00'), now)).toBe('DUE_SOON');
    expect(scheduleState(at('08:47'), now)).toBe('DUE_NOW');
    expect(scheduleState(at('08:30'), now)).toBe('LATE');
  });
});

describe('ordering for a time', () => {
  it('stores the time, returns it everywhere and tells the shop when it is for', async () => {
    const u = await employee();
    const res = await order(u.agent, { scheduledFor: at('09:00').toISOString() });
    expect(res.status).toBe(201);
    expect(res.body.scheduledFor).toBe(at('09:00').toISOString());
    expect((await u.agent.get(`/api/tea-requests/${res.body.id}`)).body.scheduledFor).toBe(at('09:00').toISOString());
    const queue = await maker.get('/api/tea-requests?scope=all&status=PENDING');
    expect(queue.body.items.find((r: { id: string }) => r.id === res.body.id).scheduledFor).toBe(at('09:00').toISOString());
    const note = await Notification.findOne({ recipientId: makerId, requestId: res.body.id, type: 'REQUEST_CREATED' }).lean();
    expect(note?.title).toBe(`New request #${res.body.requestNo} for 09:00`);
  });

  it('leaves ASAP orders without a time', async () => {
    const u = await employee();
    const res = await order(u.agent);
    expect(res.status).toBe(201);
    expect(res.body.scheduledFor).toBeNull();
  });

  it('refuses times that are not later today in office hours', async () => {
    const u = await employee();
    for (const when of [at('08:05'), at('19:00'), at('09:00', plusDays(DAY, 1)), at('07:00')]) {
      const res = await order(u.agent, { scheduledFor: when.toISOString() });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ path: 'scheduledFor' })]);
    }
    expect((await order(u.agent, { scheduledFor: 'tomorrow' })).status).toBe(400);
    expect(await TeaRequest.countDocuments({ requestedBy: u.id })).toBe(0);
  });

  it('follows the office hours and time zone in settings', async () => {
    await Setting.updateOne({ _id: GLOBAL_SETTINGS_ID }, { $set: { officeEndHour: 12 } });
    const u = await employee();
    expect((await order(u.agent, { scheduledFor: at('15:00').toISOString() })).status).toBe(400);
    expect((await order(u.agent, { scheduledFor: at('11:30').toISOString() })).status).toBe(201);
  });

  it('counts toward the open-request limit, and the same drink for another time is not a duplicate', async () => {
    const u = await employee();
    expect((await order(u.agent)).status).toBe(201);
    expect((await order(u.agent, { scheduledFor: at('15:00').toISOString() })).status).toBe(201);
    const third = await order(u.agent, { scheduledFor: at('16:00').toISOString() }, milkTea);
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('OPEN_REQUEST_LIMIT');
  });
});

describe('reminding the tea shop', () => {
  const remindersFor = (requestId: string) => Notification.find({ requestId, type: 'REQUEST_DUE' }).lean();

  it('reminds the shop once, 15 minutes before, in their language', async () => {
    const u = await employee();
    const res = await order(u.agent, { scheduledFor: at('09:00').toISOString() });
    expect((await runDueReminderCheck(at('08:40'), silentLogger)).reminded).toBe(0); // 20 minutes to go
    await runDueReminderCheck(at('08:45'), silentLogger);
    const notes = await remindersFor(res.body.id);
    expect(notes.map((n) => String(n.recipientId))).toContain(makerId);
    expect(notes.find((n) => String(n.recipientId) === makerId)!.title).toBe(`Due at 09:00: request #${res.body.requestNo}`);
    await runDueReminderCheck(at('08:50'), silentLogger);
    expect(await remindersFor(res.body.id)).toHaveLength(notes.length);
    expect(notes.some((n) => String(n.recipientId) === u.id)).toBe(false);
  });

  it('does not remind about orders whose time passed long ago (the server was asleep), but still catches a short delay', async () => {
    const u = await employee();
    const missed = await order(u.agent, { scheduledFor: at('10:00').toISOString() });
    // Asleep from 09:40 until the next morning: the 09:45 reminder never ran.
    expect((await runDueReminderCheck(new Date(at('10:00').getTime() + 24 * 3_600_000), silentLogger)).reminded).toBe(0);
    expect(await remindersFor(missed.body.id)).toHaveLength(0);
    // Waking a few minutes late still reminds (the order may still be wanted).
    await runDueReminderCheck(at('10:05'), silentLogger);
    expect((await remindersFor(missed.body.id)).length).toBeGreaterThan(0);
  });

  it('skips orders that are rejected or cancelled, and ASAP orders', async () => {
    const u = await employee();
    const asap = await order(u.agent);
    const timed = await order(u.agent, { scheduledFor: at('10:00').toISOString() }, milkTea);
    await send(u.agent, 'patch', `/api/tea-requests/${timed.body.id}/cancel`, {}).expect(200);
    const other = await employee();
    const ready = await order(other.agent, { scheduledFor: at('10:00').toISOString() });
    await send(maker, 'patch', `/api/tea-requests/${ready.body.id}/status`, { status: 'REJECTED', expectedStatus: 'PENDING', reason: 'No milk' }).expect(200);
    await runDueReminderCheck(at('09:50'), silentLogger);
    expect(await remindersFor(asap.body.id)).toHaveLength(0);
    expect(await remindersFor(timed.body.id)).toHaveLength(0);
    expect(await remindersFor(ready.body.id)).toHaveLength(0);
  });

  it('does not remind again when the order was placed inside the 15 minutes', async () => {
    const u = await employee();
    const res = await order(u.agent, { scheduledFor: at('08:12').toISOString() });
    expect(res.status).toBe(201);
    await runDueReminderCheck(at('08:01'), silentLogger);
    expect(await remindersFor(res.body.id)).toHaveLength(0);
  });
});
