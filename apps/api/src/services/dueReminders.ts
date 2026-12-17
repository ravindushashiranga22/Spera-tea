import { SCHEDULE_RULES, formatOfficeTime, getLocalizedText, type Language, type LocalizedExtras } from '@spera-tea/shared';
import type { Types } from 'mongoose';
import type { Logger } from '../lib/logger.js';
import { TeaRequest } from '../models/index.js';
import { createNotifications, publishNotifications, queueOperatorIds } from './notifications.js';
import { getSettings } from './settings.js';

type Id = Types.ObjectId;

/**
 * An order whose time passed more than this long ago gets no reminder. The scheduler runs only while the API is
 * awake (Render's free plan sleeps), so without a lower bound a server waking the next day would remind the tea
 * shop about yesterday's orders.
 */
export const STALE_REMINDER_MS = 60 * 60_000;

/** Timed orders that still need making: a READY, delivered, rejected or cancelled order needs no reminder. */
const NEEDS_MAKING = ['PENDING', 'ACCEPTED', 'PREPARING'] as const;

interface DueRequest {
  _id: Id;
  requestNo: number;
  status: (typeof NEEDS_MAKING)[number];
  scheduledFor: Date;
  requester: { fullName: string };
  items: { name: string; nameI18n?: LocalizedExtras | null; quantity: number }[];
}

const itemsText = (items: DueRequest['items'], lang: Language) =>
  items.map((i) => `${i.quantity} × ${getLocalizedText(i.name, i.nameI18n, lang)}`).join(', ');

/**
 * Reminds the tea shop about timed orders due within `SCHEDULE_RULES.reminderMinutes`: one REQUEST_DUE
 * notification (bell, toast, phone) per order to everyone who runs the queue. Each order is claimed by
 * setting `dueReminderSentAt` atomically first, so two servers (or two overlapping runs) never remind twice.
 */
export async function runDueReminderCheck(now: Date, logger: Logger): Promise<{ reminded: number }> {
  const due = await TeaRequest.find({
    scheduledFor: {
      $type: 'date',
      $gte: new Date(now.getTime() - STALE_REMINDER_MS),
      $lte: new Date(now.getTime() + SCHEDULE_RULES.reminderMinutes * 60_000),
    },
    dueReminderSentAt: null,
    status: { $in: NEEDS_MAKING },
  })
    .sort({ scheduledFor: 1 })
    .limit(100)
    .select('requestNo status scheduledFor requester.fullName items')
    .lean<DueRequest[]>();
  if (due.length === 0) return { reminded: 0 };

  const [operators, settings] = await Promise.all([queueOperatorIds(), getSettings()]);
  let reminded = 0;
  for (const r of due) {
    const claimed = await TeaRequest.updateOne({ _id: r._id, dueReminderSentAt: null }, { $set: { dueReminderSentAt: now } });
    if (claimed.modifiedCount !== 1) continue;
    reminded += 1;
    const time = formatOfficeTime(r.scheduledFor, settings.officeTimeZone);
    const saved = await createNotifications(
      operators.map((recipientId) => ({
        recipientId,
        type: 'REQUEST_DUE' as const,
        requestId: r._id,
        status: r.status,
        time,
        message: (lang: Language) => ({
          kind: 'REQUEST_DUE' as const,
          requestNo: r.requestNo,
          requester: r.requester.fullName,
          items: itemsText(r.items, lang),
          time,
        }),
      })),
    );
    publishNotifications(saved);
  }
  if (reminded > 0) logger.info('due reminders sent', { reminded });
  return { reminded };
}

/**
 * Runs the due-order check every minute with a plain timer, like the habit check (needs the API awake; on
 * Render's free plan the UptimeRobot ping does that). Overlapping runs are skipped; errors are logged.
 */
export function startDueReminderScheduler(logger: Logger, intervalMs = SCHEDULE_RULES.checkIntervalSeconds * 1000): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDueReminderCheck(new Date(), logger);
    } catch (err) {
      logger.error('due reminder check failed', { error: err instanceof Error ? err.message : String(err) });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  logger.info('due reminder check scheduled', { everySeconds: Math.round(intervalMs / 1000) });
  return () => clearInterval(timer);
}
