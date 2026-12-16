import {
  DEFAULT_LANGUAGE,
  isLanguage,
  type Language,
  orderTeaserMessage,
  type PushConfigDto,
  type PushPayload,
  type PushSubscribeInput,
  type RequestStatus,
  pushTestMessage,
} from '@spera-tea/shared';
import type { Types } from 'mongoose';
import { sendNotification } from 'web-push';
import type { Env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { type Logger, silentLogger } from '../lib/logger.js';
import { PushSubscription, User } from '../models/index.js';
import { MAX_PUSH_DEVICES_PER_USER } from '../models/pushSubscription.js';
import type { AuthContext } from './authContext.js';

/**
 * Phone and browser notifications through the standard Web Push protocol (VAPID, RFC 8292; message
 * encryption RFC 8291), done by the `web-push` library. Free: browsers deliver through their vendor's push
 * service (Google, Apple, Mozilla, Microsoft) at no cost. Messages are encrypted to each browser, so those
 * services cannot read them.
 *
 * Delivery never blocks or fails the change that caused it: it runs after the database commit, and errors
 * are logged, not thrown.
 */

type Id = Types.ObjectId;

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushSendOptions {
  /** Seconds the push service keeps the message for an offline device. */
  ttl: number;
  urgency: 'normal' | 'high';
  /** A newer message with the same topic replaces an undelivered older one (max 32 base64url chars). */
  topic?: string;
}

/** Sends one encrypted message. Rejects with an error carrying `statusCode` when the push service refuses. */
export type PushTransport = (target: PushTarget, body: string, options: PushSendOptions) => Promise<void>;

interface PushState {
  publicKey: string;
  transport: PushTransport;
}

let state: PushState | null = null;
let log: Logger = silentLogger;

/** Turns push on (keys configured) or off (null). Called at startup; tests pass a fake transport. */
export function configurePush(config: PushState | null, logger: Logger = silentLogger): void {
  state = config;
  log = logger;
}

/** The real transport: VAPID-signed, encrypted delivery with web-push. */
export function webPushTransport(env: Pick<Env, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>): PushState | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey || !privateKey || !subject) return null;
  const vapidDetails = { subject, publicKey, privateKey };
  return {
    publicKey,
    transport: async (target, body, options) => {
      await sendNotification(target, body, {
        vapidDetails,
        TTL: options.ttl,
        urgency: options.urgency,
        ...(options.topic ? { topic: options.topic } : {}),
        timeout: 10_000,
      });
    },
  };
}

export const pushConfig = (): PushConfigDto => ({ enabled: state !== null, publicKey: state?.publicKey ?? null });

function requireEnabled(): PushState {
  if (!state) throw new AppError(409, 'PUSH_DISABLED', 'Phone notifications are not set up on this server.');
  return state;
}

// ------------------------------------------------------------------------------------ subscriptions

/**
 * Saves this browser for the caller. The endpoint identifies the browser: if someone else had registered
 * the same browser (a shared phone), it now belongs to the person who subscribed last.
 */
export async function subscribe(actor: AuthContext, input: PushSubscribeInput, userAgent: string | undefined) {
  requireEnabled();
  await PushSubscription.findOneAndUpdate(
    { endpoint: input.endpoint },
    {
      $set: { userId: actor.user._id, keys: input.keys, ...(userAgent ? { userAgent: userAgent.slice(0, 300) } : {}) },
      $setOnInsert: { lastSuccessAt: null },
    },
    { upsert: true, runValidators: true },
  );
  // Keep the newest devices only.
  const extra = await PushSubscription.find({ userId: actor.user._id })
    .sort({ createdAt: -1, _id: -1 })
    .skip(MAX_PUSH_DEVICES_PER_USER)
    .select('_id')
    .lean();
  if (extra.length > 0) await PushSubscription.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
  return { devices: await PushSubscription.countDocuments({ userId: actor.user._id }) };
}

/** Forgets this browser. Only the owner's own subscription is removed; idempotent. */
export async function unsubscribe(actor: AuthContext, endpoint: string) {
  const res = await PushSubscription.deleteOne({ endpoint, userId: actor.user._id });
  return { removed: res.deletedCount === 1, devices: await PushSubscription.countDocuments({ userId: actor.user._id }) };
}

/** Removes every device of a user (account deactivated). */
export async function removeAllPushSubscriptions(userId: Id): Promise<void> {
  await PushSubscription.deleteMany({ userId });
}

// ------------------------------------------------------------------------------------------ delivery

export interface DeliveryResult {
  sent: number;
  removed: number;
  failed: number;
}

const statusOf = (err: unknown): number | undefined =>
  typeof err === 'object' && err !== null && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : undefined;

/**
 * Sends one message to every device of an active user, all at once. A device the push service reports as
 * gone (404 or 410: unsubscribed, app removed, expired) is deleted.
 */
export async function deliverToUser(
  userId: Id | string,
  payload: PushPayload | ((lang: Language) => PushPayload),
  options: PushSendOptions,
): Promise<DeliveryResult> {
  const result: DeliveryResult = { sent: 0, removed: 0, failed: 0 };
  if (!state) return result;
  const { transport } = state;
  const user = await User.findById(userId).select('status preferredLanguage').lean();
  if (user?.status !== 'ACTIVE') return result;
  const subs = await PushSubscription.find({ userId }).select('endpoint keys').lean();
  if (subs.length === 0) return result;

  const lang = isLanguage(user.preferredLanguage) ? user.preferredLanguage : DEFAULT_LANGUAGE;
  const body = JSON.stringify(typeof payload === 'function' ? payload(lang) : payload);
  const outcomes = await Promise.allSettled(
    subs.map((s) => transport({ endpoint: s.endpoint, keys: { p256dh: s.keys?.p256dh ?? '', auth: s.keys?.auth ?? '' } }, body, options)),
  );

  const gone: Id[] = [];
  const delivered: Id[] = [];
  outcomes.forEach((o, i) => {
    const sub = subs[i]!;
    if (o.status === 'fulfilled') {
      delivered.push(sub._id);
      return;
    }
    const code = statusOf(o.reason);
    if (code === 404 || code === 410) {
      gone.push(sub._id);
    } else {
      result.failed += 1;
      // The endpoint is a capability URL: log only the push service's host.
      log.warn('push delivery failed', {
        statusCode: code,
        service: new URL(sub.endpoint).host,
        error: o.reason instanceof Error ? o.reason.message.slice(0, 200) : String(o.reason),
      });
    }
  });
  result.sent = delivered.length;
  result.removed = gone.length;
  if (gone.length > 0) await PushSubscription.deleteMany({ _id: { $in: gone } });
  if (delivered.length > 0) await PushSubscription.updateMany({ _id: { $in: delivered } }, { $set: { lastSuccessAt: new Date() } });
  return result;
}

const STATUS_ICON: Partial<Record<RequestStatus, string>> = {
  ACCEPTED: '✅',
  PREPARING: '🫖',
  READY: '☕',
  DELIVERED: '🙌',
  REJECTED: '❌',
};

export interface OrderStatusUpdate {
  requestId: Id | string;
  status: RequestStatus;
  /** Already written in the recipient's language (the in-app notification's text). */
  title: string;
  body?: string | undefined;
}

/**
 * The one entry point for order updates on the phone: sends to every device the requester enabled. The
 * in-app bell and live toast are sent separately over Socket.IO and are unaffected.
 */
export async function sendOrderStatusNotification(userId: Id | string, order: OrderStatusUpdate): Promise<DeliveryResult> {
  const icon = STATUS_ICON[order.status];
  return deliverToUser(
    userId,
    {
      title: icon ? `${icon} ${order.title}` : order.title,
      ...(order.body ? { body: order.body } : {}),
      url: '/dashboard',
      tag: `request-${String(order.requestId)}`,
    },
    // A tea update an hour old is no use; "ready" and "rejected" should arrive straight away.
    { ttl: 60 * 60, urgency: order.status === 'READY' || order.status === 'REJECTED' ? 'high' : 'normal', topic: `r${String(order.requestId)}` },
  );
}

/** Fire-and-forget wrapper for use after a commit: never throws. */
export function sendOrderStatusNotificationInBackground(userId: Id | string, order: OrderStatusUpdate): void {
  if (!state) return;
  sendOrderStatusNotification(userId, order).catch((err: unknown) => {
    log.error('push delivery crashed', { error: err instanceof Error ? err.message : String(err) });
  });
}

/**
 * "Your usual drink?" on the phone (docs/habit-nudges.md). Opens the dashboard, where the suggestion card
 * lets the person change the drink, confirm or dismiss. It is stale after half an hour, so the push service
 * drops it rather than delivering it late.
 */
export function sendHabitNudgeInBackground(userId: Id | string, text: { title: string; body?: string | undefined }): void {
  if (!state) return;
  deliverToUser(
    userId,
    { title: `☕ ${text.title}`, ...(text.body ? { body: text.body } : {}), url: '/dashboard', tag: 'habit-nudge' },
    { ttl: 30 * 60, urgency: 'normal', topic: 'habit-nudge' },
  ).catch((err: unknown) => {
    log.error('push delivery crashed', { error: err instanceof Error ? err.message : String(err) });
  });
}

/** The tea shop board with one order opened and highlighted (docs/order-seen.md). */
export const shopOrderPath = (requestId: Id | string) => `/tea-shop?order=${String(requestId)}`;

/**
 * "New order" on a tea maker's phone, so the shop hears about an order while the app is closed. A teaser
 * only: no name and no drink, since a lock screen is visible to anyone nearby; the tap opens that order in
 * the app (and marks it seen). One notification per request (tag), urgent, and stale after an hour.
 */
export function sendNewRequestInBackground(
  userId: Id | string,
  request: { requestId: Id | string; time?: string | undefined },
  kind: 'new' | 'due' = 'new',
): void {
  if (!state) return;
  // "due": a timed order's reminder (docs/scheduled-orders.md); same path, its own icon and tag.
  const id = String(request.requestId);
  deliverToUser(
    userId,
    (lang) => {
      const text = kind === 'due' && request.time ? orderTeaserMessage(lang, { kind: 'due', time: request.time }) : orderTeaserMessage(lang, { kind: 'new', time: request.time });
      return {
        title: `${kind === 'due' ? '⏰' : '🔔'} ${text.title}`,
        body: text.body,
        url: shopOrderPath(id),
        tag: kind === 'due' ? `due-request-${id}` : `new-request-${id}`,
        requestId: id,
      };
    },
    { ttl: 60 * 60, urgency: 'high', topic: `${kind === 'due' ? 'd' : 'n'}${id}` },
  ).catch((err: unknown) => {
    log.error('push delivery crashed', { error: err instanceof Error ? err.message : String(err) });
  });
}

/** "Send a test notification": proves the whole path to the caller's own devices. */
export async function sendTestPush(actor: AuthContext): Promise<DeliveryResult> {
  requireEnabled();
  const lang = isLanguage(actor.user.preferredLanguage) ? actor.user.preferredLanguage : DEFAULT_LANGUAGE;
  const text = pushTestMessage(lang);
  const result = await deliverToUser(actor.user._id, { ...text, url: '/dashboard', tag: 'test' }, { ttl: 5 * 60, urgency: 'high' });
  if (result.sent === 0) throw new AppError(409, 'NO_PUSH_DEVICE', 'No phone or browser is set up for notifications yet.');
  return result;
}
