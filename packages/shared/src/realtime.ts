import { NOTIFICATION_TYPES, type NotificationType } from './schemas/notifications.js';
import type { RequestStatus } from './status.js';

/**
 * Socket.IO contract (docs/architecture.md#6-real-time-phase-5).
 * Server → client only. Events are hints that something changed: clients re-read through REST, which
 * enforces permissions, so tea request events carry no personal data.
 */
export const SOCKET_PATH = '/socket.io';

export const REALTIME_EVENTS = {
  requestCreated: 'teaRequest.created',
  requestUpdated: 'teaRequest.updated',
  /** The tea shop opened an order for the first time (docs/order-seen.md). */
  requestSeen: 'teaRequest.seen',
  notificationCreated: 'notification.created',
} as const;

export interface RealtimeEnvelope {
  /** Unique per event; clients drop events they have already seen (duplicate delivery). */
  eventId: string;
  /** ISO time the change was committed. */
  at: string;
}

export interface TeaRequestEvent extends RealtimeEnvelope {
  requestId: string;
  requestNo: number;
  status: RequestStatus;
  /** Number of status changes so far; a higher value is newer (drop out-of-order events). */
  version: number;
  /** Preferred delivery time (ISO), or null for "as soon as possible". */
  scheduledFor?: string | null;
  /** When the tea shop first saw the order (ISO), or null while unseen. Sent with teaRequest.seen. */
  seenAt?: string | null;
}

export interface NotificationEvent extends RealtimeEnvelope {
  notification: NotificationDto;
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  requestId?: string;
  /** Status the request moved to, for REQUEST_STATUS_CHANGED. */
  status?: RequestStatus;
  title: string;
  body?: string;
  readAt: string | null;
  createdAt: string;
}

/** Reasons a socket connection is refused, sent as `connect_error.message`. */
export const SOCKET_ERRORS = {
  unauthenticated: 'UNAUTHENTICATED',
  passwordChangeRequired: 'PASSWORD_CHANGE_REQUIRED',
  tooManyConnections: 'TOO_MANY_CONNECTIONS',
} as const;

// ------------------------------------------------------------------------------ payload validation
// Clients check event shapes before use: a malformed event is ignored rather than trusted.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
const isStatus = (v: unknown): v is RequestStatus =>
  typeof v === 'string' && ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'REJECTED', 'CANCELLED'].includes(v);
const isEnvelope = (v: Record<string, unknown>) =>
  typeof v.eventId === 'string' && v.eventId.length > 0 && v.eventId.length <= 64 && typeof v.at === 'string';

const isOptionalIso = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !Number.isNaN(Date.parse(v)));

export function isTeaRequestEvent(v: unknown): v is TeaRequestEvent {
  return (
    isObject(v) &&
    isEnvelope(v) &&
    isId(v.requestId) &&
    Number.isInteger(v.requestNo) &&
    isStatus(v.status) &&
    Number.isInteger(v.version) &&
    isOptionalIso(v.scheduledFor) &&
    isOptionalIso(v.seenAt)
  );
}

export function isNotificationEvent(v: unknown): v is NotificationEvent {
  if (!isObject(v) || !isEnvelope(v) || !isObject(v.notification)) return false;
  const n = v.notification;
  return (
    isId(n.id) &&
    (NOTIFICATION_TYPES as readonly unknown[]).includes(n.type) &&
    typeof n.title === 'string' &&
    n.title.length <= 120 &&
    (n.body === undefined || (typeof n.body === 'string' && n.body.length <= 300)) &&
    (n.status === undefined || isStatus(n.status)) &&
    (n.requestId === undefined || isId(n.requestId)) &&
    typeof n.createdAt === 'string'
  );
}
