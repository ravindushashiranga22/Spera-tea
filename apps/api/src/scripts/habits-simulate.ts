/**
 * DEVELOPMENT ONLY: try the "your usual drink?" suggestion without waiting days (docs/habit-nudges.md).
 *
 * 1. Give someone a habit: past delivered orders of one drink at about one time on the last few weekdays.
 *      npm run habits:simulate -w @spera-tea/api -- --email someone@spera.local --item "Plain Tea" --time 08:00
 * 2. Run the check as if it were a given time today (the habit time + 15 to 44 minutes sends a suggestion).
 *      npm run habits:simulate -w @spera-tea/api -- --check-at 08:20
 * Both can be given together. Reload the dashboard to see the card (this script cannot reach the running
 * server's live connections; the phone push is sent if VAPID keys are set).
 *
 * Refuses to run with NODE_ENV=production: it writes made-up orders.
 */
import { parseArgs } from 'node:util';
import { formatMinuteOfDay } from '@spera-tea/shared';
import { loadDotEnvFile, loadEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { consoleLogger } from '../lib/logger.js';
import { isWeekend, localParts } from '../lib/officeTime.js';
import { CASE_INSENSITIVE, Department, TeaItem, TeaRequest, User, nextSequence } from '../models/index.js';
import { TEA_REQUEST_COUNTER } from '../seed/data.js';
import { runHabitNudgeCheck } from '../services/habits.js';
import { configurePush, webPushTransport } from '../services/push.js';
import { getSettings } from '../services/settings.js';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    item: { type: 'string', default: 'Plain Tea' },
    time: { type: 'string', default: '08:00' },
    days: { type: 'string', default: '3' },
    quantity: { type: 'string', default: '1' },
    'check-at': { type: 'string' },
  },
});

const hhmm = (v: string) => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v);
  if (!m) throw new Error(`"${v}" is not a time like 08:00`);
  return Number(m[1]) * 60 + Number(m[2]);
};

/** The instant that is `minute` past midnight on the office-local day containing `ref`. */
function officeInstant(ref: Date, minute: number, tz: string): Date {
  const here = localParts(ref, tz);
  let guess = new Date(ref.getTime() + (minute - here.minute) * 60_000);
  // Correct for a day boundary or a daylight-saving jump between ref and the target.
  for (let i = 0; i < 2; i++) {
    const p = localParts(guess, tz);
    const dayShift = p.day === here.day ? 0 : p.day > here.day ? -1440 : 1440;
    guess = new Date(guess.getTime() + (minute - p.minute + dayShift) * 60_000);
  }
  return guess;
}

loadDotEnvFile();
const logger = consoleLogger;

try {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') throw new Error('habits:simulate writes made-up orders and never runs in production.');
  await connectDatabase(env, { logger });
  configurePush(webPushTransport(env), logger);
  const settings = await getSettings();
  const tz = settings.officeTimeZone;
  const now = new Date();

  if (values.email) {
    const user = await User.findOne({ email: values.email.toLowerCase() }).lean();
    const item = await TeaItem.findOne({ name: values.item }).collation(CASE_INSENSITIVE).lean();
    if (!user) throw new Error(`No user ${values.email}.`);
    if (!item) throw new Error(`No menu item "${values.item}".`);
    const dept = await Department.findById(user.departmentId).lean();
    if (!dept) throw new Error('That user has no department.');
    const minute = hhmm(values.time);
    const days = Math.max(1, Math.min(10, Number(values.days) || 3));
    const quantity = Math.max(1, Math.min(item.maxQuantityPerRequest, Number(values.quantity) || 1));

    // The last `days` weekdays before today, at the time give or take a few minutes.
    const placed: string[] = [];
    for (let back = 1; placed.length < days && back <= 21; back++) {
      const day = new Date(now.getTime() - back * 24 * 60 * 60 * 1000);
      if (isWeekend(localParts(day, tz).weekday)) continue;
      const jitter = [-5, 0, 5, -10, 10][placed.length % 5]!;
      const at = officeInstant(day, Math.max(0, Math.min(1439, minute + jitter)), tz);
      await TeaRequest.collection.insertOne({
        requestNo: await nextSequence(TEA_REQUEST_COUNTER),
        requestedBy: user._id,
        requester: { fullName: user.fullName, employeeId: user.employeeId, departmentId: dept._id, departmentName: dept.name },
        items: [{ teaItemId: item._id, name: item.name, ...(item.nameI18n ? { nameI18n: item.nameI18n } : {}), quantity }],
        status: 'DELIVERED',
        statusHistory: [{ from: null, to: 'PENDING', by: user._id, at }],
        completedAt: at,
        createdAt: at,
        updatedAt: at,
      });
      placed.push(`${localParts(at, tz).day} ${formatMinuteOfDay(localParts(at, tz).minute)}`);
    }
    logger.info('past orders added', { user: values.email, item: item.name, at: placed, timeZone: tz });
  }

  if (values['check-at']) {
    const at = officeInstant(now, hhmm(values['check-at']), tz);
    const result = await runHabitNudgeCheck(at, logger);
    logger.info('habit check run', { as: `${localParts(at, tz).day} ${values['check-at']} (${tz})`, ...result });
  }

  if (!values.email && !values['check-at']) logger.info('Nothing to do: give --email (and --item, --time) and/or --check-at HH:MM.');
  // Let a background push finish before closing the connection.
  await new Promise((r) => setTimeout(r, 1500));
} catch (err) {
  logger.error('habits:simulate failed', { error: err instanceof Error ? err.message : String(err) });
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
