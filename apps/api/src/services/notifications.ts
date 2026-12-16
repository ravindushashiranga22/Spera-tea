import { randomUUID } from 'node:crypto';
import {
  DEFAULT_LANGUAGE,
  type Language,
  type NotificationMessageInput,
  REALTIME_EVENTS,
  isLanguage,
  notificationMessage,
  type NotificationDto,
  type NotificationType,
  type RequestStatus,
} from '@spera-tea/shared';
import type { Types } from 'mongoose';
import { notFound } from '../lib/errors.js';
import { page } from '../lib/query.js';
import { Notification, Role, User } from '../models/index.js';
import { realtime } from '../realtime/hub.js';
import { sendHabitNudgeInBackground, sendNewRequestInBackground, sendOrderStatusNotificationInBackground } from './push.js';
import type { AuthContext } from './authContext.js';

type Id = Types.ObjectId;

interface NotificationLike {
  _id: Id;
  recipientId: Id;
  type: NotificationType;
  requestId?: Id | null;
  status?: RequestStatus | null;
  title: string;
  body?: string | null;
  readAt?: Date | null;
  createdAt: Date;
}

export const toNotificationDto = (n: NotificationLike): NotificationDto => ({
  id: String(n._id),
  type: n.type,
  ...(n.requestId ? { requestId: String(n.requestId) } : {}),
  ...(n.status ? { status: n.status } : {}),
  title: n.title,
  ...(n.body ? { body: n.body } : {}),
  readAt: n.readAt ? n.readAt.toISOString() : null,
  createdAt: n.createdAt.toISOString(),
});

export interface NewNotification {
  recipientId: Id;
  type: NotificationType;
  requestId?: Id;
  status?: RequestStatus;
  /** Builds the message for one language; it is written in each recipient's preferred language. */
  message: (lang: Language) => NotificationMessageInput;
  /** Office time of a timed order, for the phone teaser (which carries no name or drink). Not stored. */
  time?: string | undefined;
}

/** A saved notification, plus what the phone teaser needs. */
type SavedNotification = NotificationLike & { time?: string | undefined };

/** Each recipient's preferred language (English when unset). */
async function languagesOf(ids: Id[]): Promise<Map<string, Language>> {
  const users = await User.find({ _id: { $in: ids } }).select('preferredLanguage').lean();
  return new Map(users.map((u) => [String(u._id), isLanguage(u.preferredLanguage) ? u.preferredLanguage : DEFAULT_LANGUAGE]));
}

/** Inserts notifications. Call inside the transaction of the change they describe. */
export async function createNotifications(items: NewNotification[]): Promise<SavedNotification[]> {
  if (items.length === 0) return [];
  const langs = await languagesOf(items.map((i) => i.recipientId));
  const rows = items.map(({ message, time: _time, ...rest }) => {
    const text = notificationMessage(langs.get(String(rest.recipientId)) ?? DEFAULT_LANGUAGE, message(langs.get(String(rest.recipientId)) ?? DEFAULT_LANGUAGE));
    return { ...rest, title: text.title.slice(0, 120), ...(text.body ? { body: text.body.slice(0, 300) } : {}) };
  });
  const docs = await Notification.create(rows, { ordered: true });
  return docs.map((d, i) => ({ ...(d.toObject() as unknown as NotificationLike), time: items[i]!.time }));
}

/**
 * After commit: push each saved notification to its recipient's sockets (in-app bell and toast) and, for order
 * updates and habit suggestions, to the phones and browsers the recipient enabled for Web Push.
 */
export function publishNotifications(saved: SavedNotification[]): void {
  for (const n of saved) {
    if (n.type === 'REQUEST_STATUS_CHANGED' && n.requestId && n.status) {
      sendOrderStatusNotificationInBackground(n.recipientId, { requestId: n.requestId, status: n.status, title: n.title, body: n.body ?? undefined });
    } else if (n.type === 'REQUEST_CREATED' && n.requestId) {
      // The phone gets a teaser (no name or drink); the in-app bell below keeps the full text.
      sendNewRequestInBackground(n.recipientId, { requestId: n.requestId, time: n.time });
    } else if (n.type === 'REQUEST_DUE' && n.requestId) {
      sendNewRequestInBackground(n.recipientId, { requestId: n.requestId, time: n.time }, 'due');
    } else if (n.type === 'HABIT_NUDGE') {
      sendHabitNudgeInBackground(n.recipientId, { title: n.title, body: n.body ?? undefined });
    }
    realtime().toUser(String(n.recipientId), REALTIME_EVENTS.notificationCreated, {
      eventId: randomUUID(),
      at: n.createdAt.toISOString(),
      notification: toNotificationDto(n),
    });
  }
}

/** Active users whose active roles let them manage employees (they get "new sign-up" notifications). */
export async function employeeManagerIds(): Promise<Id[]> {
  const roles = await Role.find({ isActive: true, permissionCodes: 'MANAGE_EMPLOYEES' }).select('_id').lean();
  if (roles.length === 0) return [];
  const users = await User.find({ status: 'ACTIVE', roleIds: { $in: roles.map((r) => r._id) } })
    .select('_id')
    .lean<{ _id: Id }[]>();
  return users.map((u) => u._id);
}

/** Active users whose active roles let them run the tea queue (they get "new request" notifications). */
export async function queueOperatorIds(): Promise<Id[]> {
  const roles = await Role.find({ isActive: true, permissionCodes: 'MANAGE_TEA_REQUESTS' }).select('_id').lean();
  if (roles.length === 0) return [];
  const users = await User.find({ status: 'ACTIVE', roleIds: { $in: roles.map((r) => r._id) } })
    .select('_id')
    .lean<{ _id: Id }[]>();
  return users.map((u) => u._id);
}

// ------------------------------------------------------------------------------------------- REST

export async function listNotifications(actor: AuthContext, q: { page: number; pageSize: number; unreadOnly?: boolean | undefined }) {
  const filter = { recipientId: actor.user._id, ...(q.unreadOnly ? { readAt: null } : {}) };
  const [docs, total] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .lean<NotificationLike[]>(),
    Notification.countDocuments(filter),
  ]);
  return page(docs.map(toNotificationDto), total, q);
}

export async function unreadCount(actor: AuthContext) {
  return { count: await Notification.countDocuments({ recipientId: actor.user._id, readAt: null }) };
}

/** Only the recipient can mark a notification read; anyone else gets 404. Idempotent. */
export async function markRead(actor: AuthContext, id: string) {
  const own = { _id: id, recipientId: actor.user._id };
  const doc =
    (await Notification.findOneAndUpdate({ ...own, readAt: null }, { $set: { readAt: new Date() } }, { returnDocument: 'after' }).lean<NotificationLike>()) ??
    (await Notification.findOne(own).lean<NotificationLike>());
  if (!doc) throw notFound('Notification');
  return toNotificationDto(doc);
}

export async function markAllRead(actor: AuthContext) {
  const res = await Notification.updateMany({ recipientId: actor.user._id, readAt: null }, { $set: { readAt: new Date() } });
  return { updated: res.modifiedCount };
}
