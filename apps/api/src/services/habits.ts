import {
  type CreateTeaRequestInput,
  HABIT_RULES,
  type HabitDto,
  type HabitNudgeDto,
  type HabitPattern,
  type LocalizedExtras,
  type MyHabitsDto,
  type RequestStatus,
  formatMinuteOfDay,
  getLocalizedText,
} from '@spera-tea/shared';
import type { Types } from 'mongoose';
import { AppError, notFound } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { isWeekend, localParts } from '../lib/officeTime.js';
import { HabitNudge, Role, TeaItem, TeaRequest, User } from '../models/index.js';
import type { AuthContext } from './authContext.js';
import { createNotifications, publishNotifications } from './notifications.js';
import { getSettings, type SettingsDto } from './settings.js';
import { createTeaRequest } from './teaRequests.js';

/**
 * Order habits and the "missed routine" nudge (docs/habit-nudges.md).
 *
 * Detection is a pure function of a person's recent orders, so it is the same every time it runs and is
 * tested on its own. Nothing here ever places an order by itself: a nudge only suggests, and an order is
 * created only when the person confirms it, through the normal createTeaRequest checks.
 */

type Id = Types.ObjectId;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Orders the person changed their mind about, or the shop refused, are not habits. */
const NOT_A_HABIT: readonly RequestStatus[] = ['CANCELLED', 'REJECTED'];

export interface HabitOrder {
  createdAt: Date;
  status: RequestStatus;
  items: { teaItemId: Id | string; name: string; nameI18n?: LocalizedExtras | null; quantity: number }[];
  instructions?: string | null;
}

export interface Habit extends HabitDto {
  /** Most recent order behind the habit; breaks ties. */
  lastAt: Date;
}

interface Point {
  day: string;
  weekday: number;
  minute: number;
  at: Date;
  quantity: number;
  instructions?: string;
  name: string;
  nameI18n?: LocalizedExtras | null;
}

const median = (sorted: number[]) => sorted[Math.floor((sorted.length - 1) / 2)]!;
const round = (minute: number) => Math.min(1439, Math.round(minute / HABIT_RULES.roundToMinutes) * HABIT_RULES.roundToMinutes);

/** Keeps the point nearest `center` on each day: two cups on one morning still count as one day. */
function onePerDay(points: Point[], center: number): Point[] {
  const best = new Map<string, Point>();
  for (const p of points) {
    const kept = best.get(p.day);
    if (!kept || Math.abs(p.minute - center) < Math.abs(kept.minute - center) || (Math.abs(p.minute - center) === Math.abs(kept.minute - center) && p.at > kept.at)) {
      best.set(p.day, p);
    }
  }
  return [...best.values()];
}

/** The most common quantity; ties go to the most recent order. */
function usualQuantity(points: Point[]): number {
  const counts = new Map<number, { n: number; last: number }>();
  for (const p of points) {
    const c = counts.get(p.quantity) ?? { n: 0, last: 0 };
    counts.set(p.quantity, { n: c.n + 1, last: Math.max(c.last, p.at.getTime()) });
  }
  return [...counts.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last)[0]![0];
}

/**
 * Finds a person's habits in their orders: for each drink, groups orders made within ±windowMinutes of each
 * other and keeps a group seen on at least minDays different days. A drink can have more than one habit
 * (morning and afternoon). When two drinks are habits at about the same time, the stronger one wins, so a
 * person never gets two suggestions for one tea break.
 */
export function detectHabits(orders: HabitOrder[], opts: { timeZone: string; now: Date }): Habit[] {
  const since = opts.now.getTime() - HABIT_RULES.lookbackDays * DAY_MS;
  const byItem = new Map<string, Point[]>();
  for (const o of orders) {
    if (NOT_A_HABIT.includes(o.status) || o.createdAt.getTime() < since || o.createdAt > opts.now) continue;
    const local = localParts(o.createdAt, opts.timeZone);
    for (const line of o.items) {
      const key = String(line.teaItemId).toLowerCase();
      const list = byItem.get(key) ?? [];
      list.push({
        ...local,
        at: o.createdAt,
        quantity: line.quantity,
        ...(o.instructions?.trim() ? { instructions: o.instructions.trim() } : {}),
        name: line.name,
        nameI18n: line.nameI18n,
      });
      byItem.set(key, list);
    }
  }

  const found: Habit[] = [];
  const W = HABIT_RULES.windowMinutes;
  for (const [teaItemId, all] of [...byItem.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    let remaining = [...all].sort((a, b) => a.minute - b.minute || a.at.getTime() - b.at.getTime());
    for (;;) {
      // The densest group: the point whose ±W neighbourhood covers the most distinct days.
      let bestGroup: Point[] = [];
      let bestDays = 0;
      for (const p of remaining) {
        const group = remaining.filter((q) => Math.abs(q.minute - p.minute) <= W);
        const days = new Set(group.map((q) => q.day)).size;
        if (days > bestDays) {
          bestDays = days;
          bestGroup = group;
        }
      }
      if (bestDays < HABIT_RULES.minDays) break;

      // Re-centre on the group's median time, then keep one order per day.
      const center = median(bestGroup.map((q) => q.minute).sort((a, b) => a - b));
      const near = remaining.filter((q) => Math.abs(q.minute - center) <= W);
      const daily = onePerDay(near, center);
      if (daily.length < HABIT_RULES.minDays) {
        remaining = remaining.filter((q) => !bestGroup.includes(q));
        continue;
      }
      const latest = daily.reduce((a, b) => (b.at > a.at ? b : a));
      const pattern: HabitPattern = daily.every((q) => !isWeekend(q.weekday)) ? 'WEEKDAYS' : 'ALL';
      found.push({
        teaItemId,
        name: latest.name,
        ...(latest.nameI18n && (latest.nameI18n.si || latest.nameI18n.ta) ? { nameI18n: { ...(latest.nameI18n.si ? { si: latest.nameI18n.si } : {}), ...(latest.nameI18n.ta ? { ta: latest.nameI18n.ta } : {}) } } : {}),
        quantity: usualQuantity(daily),
        ...(latest.instructions ? { instructions: latest.instructions } : {}),
        minuteOfDay: round(median(daily.map((q) => q.minute).sort((a, b) => a - b))),
        days: daily.length,
        pattern,
        lastAt: latest.at,
      });
      remaining = remaining.filter((q) => !near.includes(q));
    }
  }

  // One suggestion per tea break: the habit with more days (then the more recent one) wins.
  const ranked = [...found].sort((a, b) => b.days - a.days || b.lastAt.getTime() - a.lastAt.getTime() || a.teaItemId.localeCompare(b.teaItemId));
  const kept: Habit[] = [];
  for (const h of ranked) {
    if (kept.every((k) => Math.abs(k.minuteOfDay - h.minuteOfDay) > W)) kept.push(h);
  }
  return kept.sort((a, b) => a.minuteOfDay - b.minuteOfDay);
}

const toHabitDto = ({ lastAt: _lastAt, ...h }: Habit): HabitDto => h;

/** True when the office rules allow suggestions at this moment. */
export function withinOfficeHours(settings: SettingsDto, now: Date): boolean {
  const local = localParts(now, settings.officeTimeZone);
  if (settings.officeWeekdaysOnly && isWeekend(local.weekday)) return false;
  return local.minute >= settings.officeStartHour * 60 && local.minute < settings.officeEndHour * 60;
}

const ORDER_FIELDS = 'requestedBy createdAt status items instructions';

// ------------------------------------------------------------------------------------- the check

export interface NudgeCheckResult {
  /** Why nothing was checked, when nothing was. */
  skipped?: 'DISABLED' | 'OUTSIDE_OFFICE_HOURS';
  usersChecked: number;
  sent: number;
}

interface NudgeLike {
  _id: Id;
  userId: Id;
  day: string;
  minuteOfDay: number;
  pattern: HabitPattern;
  suggestion: { teaItemId: Id; name: string; nameI18n?: LocalizedExtras | null; quantity: number; instructions?: string | null };
  status: HabitNudgeDto['status'];
  requestId?: Id | null;
  createdAt: Date;
}

/**
 * Looks for habits whose time has just passed without an order, and sends one suggestion for each.
 * Run every few minutes by the scheduler; safe to run more often or from two servers at once, because the
 * unique (userId, day, habitKey) index lets only one suggestion per habit per day be stored.
 */
export async function runHabitNudgeCheck(now: Date = new Date(), logger?: Logger): Promise<NudgeCheckResult> {
  const settings = await getSettings();
  if (!settings.habitNudgesEnabled) return { skipped: 'DISABLED', usersChecked: 0, sent: 0 };
  if (!withinOfficeHours(settings, now)) return { skipped: 'OUTSIDE_OFFICE_HOURS', usersChecked: 0, sent: 0 };
  const tz = settings.officeTimeZone;
  const today = localParts(now, tz);
  const since = new Date(now.getTime() - HABIT_RULES.lookbackDays * DAY_MS);

  // Only people who ordered recently can have a habit; of those, only active ones who may still order
  // (a role with CREATE_TEA_REQUEST, checked by permission, never by role name) and did not opt out.
  const recentIds = await TeaRequest.distinct('requestedBy', { createdAt: { $gte: since }, status: { $nin: NOT_A_HABIT } });
  if (recentIds.length === 0) return { usersChecked: 0, sent: 0 };
  const orderingRoles = await Role.find({ isActive: true, permissionCodes: 'CREATE_TEA_REQUEST' }).select('_id').lean();
  const users = await User.find({
    _id: { $in: recentIds },
    status: 'ACTIVE',
    habitNudgesOptOut: { $ne: true },
    roleIds: { $in: orderingRoles.map((r) => r._id) },
  })
    .select('_id')
    .lean<{ _id: Id }[]>();
  if (users.length === 0) return { usersChecked: 0, sent: 0 };

  const orders = await TeaRequest.find({ requestedBy: { $in: users.map((u) => u._id) }, createdAt: { $gte: since } })
    .select(ORDER_FIELDS)
    .lean<(HabitOrder & { requestedBy: Id })[]>();
  const ordersOf = new Map<string, (HabitOrder & { requestedBy: Id })[]>();
  for (const o of orders) {
    const list = ordersOf.get(String(o.requestedBy)) ?? [];
    list.push(o);
    ordersOf.set(String(o.requestedBy), list);
  }
  const todaysNudges = await HabitNudge.find({ userId: { $in: users.map((u) => u._id) }, day: today.day })
    .select('userId minuteOfDay suggestion.teaItemId')
    .lean<{ userId: Id; minuteOfDay: number; suggestion: { teaItemId: Id } }[]>();
  const onMenu = new Set(
    (await TeaItem.find({ isActive: true }).select('_id').lean<{ _id: Id }[]>()).map((i) => String(i._id)),
  );

  let sent = 0;
  for (const user of users) {
    const mine = ordersOf.get(String(user._id)) ?? [];
    for (const habit of detectHabits(mine, { timeZone: tz, now })) {
      if (habit.pattern === 'WEEKDAYS' && isWeekend(today.weekday)) continue;
      const late = today.minute - habit.minuteOfDay;
      if (late < HABIT_RULES.nudgeAfterMinutes || late >= HABIT_RULES.nudgeUntilMinutes) continue;
      // Withdrawn from the menu: nothing sensible to suggest. (Out of stock is fine: they can swap.)
      if (!onMenu.has(habit.teaItemId)) continue;
      // Already ordered something (anything) since shortly before the usual time: not missed.
      const windowStart = habit.minuteOfDay - HABIT_RULES.windowMinutes;
      const orderedAlready = mine.some((o) => {
        const at = localParts(o.createdAt, tz);
        return at.day === today.day && at.minute >= windowStart;
      });
      if (orderedAlready) continue;
      // Already suggested today (the habit time may have shifted a few minutes since).
      const suggested = todaysNudges.some(
        (n) => String(n.userId) === String(user._id) && String(n.suggestion.teaItemId) === habit.teaItemId && Math.abs(n.minuteOfDay - habit.minuteOfDay) <= HABIT_RULES.windowMinutes,
      );
      if (suggested) continue;

      if (await sendNudge(user._id, today.day, habit)) sent += 1;
    }
  }
  if (sent > 0) logger?.info('habit nudges sent', { sent, usersChecked: users.length });
  return { usersChecked: users.length, sent };
}

async function sendNudge(userId: Id, day: string, habit: Habit): Promise<boolean> {
  let nudge;
  try {
    nudge = await HabitNudge.create({
      userId,
      day,
      habitKey: `${habit.teaItemId}@${habit.minuteOfDay}`,
      minuteOfDay: habit.minuteOfDay,
      pattern: habit.pattern,
      suggestion: {
        teaItemId: habit.teaItemId,
        name: habit.name,
        ...(habit.nameI18n ? { nameI18n: habit.nameI18n } : {}),
        quantity: habit.quantity,
        ...(habit.instructions ? { instructions: habit.instructions } : {}),
      },
      status: 'SENT',
    });
  } catch (err) {
    // Another check stored it first.
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) return false;
    throw err;
  }
  const time = formatMinuteOfDay(habit.minuteOfDay);
  const saved = await createNotifications([
    {
      recipientId: userId,
      type: 'HABIT_NUDGE',
      message: (lang) => ({ kind: 'HABIT_NUDGE', item: getLocalizedText(habit.name, habit.nameI18n, lang), time }),
    },
  ]);
  publishNotifications(saved);
  return Boolean(nudge);
}

// ------------------------------------------------------------------------------------------- REST

const toNudgeDto = (n: NudgeLike): HabitNudgeDto => ({
  id: String(n._id),
  day: n.day,
  status: n.status,
  minuteOfDay: n.minuteOfDay,
  pattern: n.pattern,
  suggestion: {
    teaItemId: String(n.suggestion.teaItemId),
    name: n.suggestion.name,
    ...(n.suggestion.nameI18n && (n.suggestion.nameI18n.si || n.suggestion.nameI18n.ta)
      ? { nameI18n: { ...(n.suggestion.nameI18n.si ? { si: n.suggestion.nameI18n.si } : {}), ...(n.suggestion.nameI18n.ta ? { ta: n.suggestion.nameI18n.ta } : {}) } }
      : {}),
    quantity: n.suggestion.quantity,
    ...(n.suggestion.instructions ? { instructions: n.suggestion.instructions } : {}),
  },
  ...(n.requestId ? { requestId: String(n.requestId) } : {}),
  createdAt: n.createdAt.toISOString(),
});

/** Your habits as the app sees them (shown so the suggestions are never a mystery). */
export async function getMyHabits(actor: AuthContext, now: Date = new Date()): Promise<MyHabitsDto> {
  const settings = await getSettings();
  const optedOut = (await User.findById(actor.user._id).select('habitNudgesOptOut').lean())?.habitNudgesOptOut === true;
  const since = new Date(now.getTime() - HABIT_RULES.lookbackDays * DAY_MS);
  const orders = await TeaRequest.find({ requestedBy: actor.user._id, createdAt: { $gte: since } }).select(ORDER_FIELDS).lean<HabitOrder[]>();
  return {
    enabled: !optedOut,
    officeEnabled: settings.habitNudgesEnabled,
    habits: detectHabits(orders, { timeZone: settings.officeTimeZone, now }).map(toHabitDto),
  };
}

/** Switches your own suggestions on or off. Turning them off also closes today's open suggestions. */
export async function setHabitPreference(actor: AuthContext, enabled: boolean): Promise<MyHabitsDto> {
  await User.updateOne({ _id: actor.user._id }, { $set: { habitNudgesOptOut: !enabled } });
  if (!enabled) {
    await HabitNudge.updateMany({ userId: actor.user._id, status: 'SENT' }, { $set: { status: 'DISMISSED', closedAt: new Date() } });
  }
  return getMyHabits(actor);
}

/**
 * Today's open suggestions for the dashboard card. A suggestion disappears once you order anything after it
 * was sent (you may have ordered from the normal menu instead), or once it is a day old.
 */
export async function listTodaysNudges(actor: AuthContext, now: Date = new Date()): Promise<HabitNudgeDto[]> {
  const settings = await getSettings();
  if (!settings.habitNudgesEnabled) return [];
  const today = localParts(now, settings.officeTimeZone).day;
  const nudges = await HabitNudge.find({ userId: actor.user._id, day: today, status: 'SENT' }).sort({ minuteOfDay: 1 }).lean<NudgeLike[]>();
  if (nudges.length === 0) return [];
  const oldest = nudges.reduce((a, b) => (b.createdAt < a.createdAt ? b : a)).createdAt;
  const laterOrders = await TeaRequest.find({ requestedBy: actor.user._id, createdAt: { $gt: oldest } }).select('createdAt').lean<{ createdAt: Date }[]>();
  return nudges.filter((n) => !laterOrders.some((o) => o.createdAt > n.createdAt)).map(toNudgeDto);
}

async function ownNudge(actor: AuthContext, id: string): Promise<NudgeLike> {
  const nudge = await HabitNudge.findOne({ _id: id, userId: actor.user._id }).lean<NudgeLike>();
  if (!nudge) throw notFound('Suggestion');
  return nudge;
}

const closed = () => new AppError(409, 'NUDGE_CLOSED', 'This suggestion was already ordered or dismissed.');

/** "Not today". Idempotent for a suggestion that is already dismissed. */
export async function dismissNudge(actor: AuthContext, id: string): Promise<HabitNudgeDto> {
  const nudge = await ownNudge(actor, id);
  if (nudge.status === 'DISMISSED') return toNudgeDto(nudge);
  const updated = await HabitNudge.findOneAndUpdate(
    { _id: nudge._id, status: 'SENT' },
    { $set: { status: 'DISMISSED', closedAt: new Date() } },
    { returnDocument: 'after' },
  ).lean<NudgeLike>();
  if (!updated) throw closed();
  return toNudgeDto(updated);
}

/**
 * "Confirm & order": places the order the person chose, which may be a different drink, quantity or note
 * than the suggestion. It goes through createTeaRequest, so every normal rule applies (menu, stock,
 * per-item limit, duplicates, open-request limit) and the tea shop sees an ordinary request.
 * The suggestion is claimed first, so a double click cannot place two orders; if the order is refused the
 * suggestion is reopened and the person can try again.
 */
export async function confirmNudge(actor: AuthContext, id: string, input: CreateTeaRequestInput) {
  const nudge = await ownNudge(actor, id);
  const claimed = await HabitNudge.findOneAndUpdate(
    { _id: nudge._id, status: 'SENT' },
    { $set: { status: 'ORDERED', closedAt: new Date() } },
    { returnDocument: 'after' },
  ).lean<NudgeLike>();
  if (!claimed) throw closed();
  let request;
  try {
    request = await createTeaRequest(actor, input);
  } catch (err) {
    await HabitNudge.updateOne({ _id: nudge._id, status: 'ORDERED', requestId: { $exists: false } }, { $set: { status: 'SENT' }, $unset: { closedAt: 1 } });
    throw err;
  }
  const done = await HabitNudge.findOneAndUpdate({ _id: nudge._id }, { $set: { requestId: request.id } }, { returnDocument: 'after' }).lean<NudgeLike>();
  return { nudge: toNudgeDto(done ?? claimed), request };
}
