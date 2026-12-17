import {
  DEFAULT_SETTINGS,
  OPEN_STATUSES,
  findTransition,
  isTerminal,
  type MarkTeaRequestSeenInput,
  countsAsTeaShop,
  type UpdateTeaRequestStatusInput,
  REALTIME_EVENTS,
  type CreateTeaRequestInput,
  type TeaRequestEvent,
  type RequestStatus,
  type Language,
  type LocalizedExtras,
  type NotificationMessageInput,
  getLocalizedText,
  formatOfficeTime,
  scheduleProblem,
  SCHEDULE_RULES,
  type OfficeHours,
  type ScheduleProblem,
} from '@spera-tea/shared';
import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import { AppError, badRequest, forbidden, notFound, type ErrorDetail } from '../lib/errors.js';
import { escapeRegex, page, sortSpec } from '../lib/query.js';
import { Counter, Department, GLOBAL_SETTINGS_ID, Setting, TeaItem, TeaRequest, User, nextSequence } from '../models/index.js';
import { TEA_REQUEST_COUNTER } from '../seed/data.js';
import { realtime } from '../realtime/hub.js';
import type { AuthContext } from './authContext.js';
import { getSettings } from './settings.js';
import { createNotifications, publishNotifications, queueOperatorIds } from './notifications.js';
import { inTransaction } from './rbac.js';

type Id = Types.ObjectId;

/** Same items and quantities submitted again within this window counts as an accidental duplicate. */
export const DUPLICATE_WINDOW_MS = 60_000;

interface StatusChange {
  from?: RequestStatus | null;
  to: RequestStatus;
  by: Id;
  at: Date;
  reason?: string | null;
}

interface TeaRequestLike {
  _id: Id;
  requestNo: number;
  requestedBy: Id;
  requester: { fullName: string; employeeId: string; departmentId: Id; departmentName: string };
  items: { teaItemId: Id; name: string; nameI18n?: LocalizedExtras | null; quantity: number }[];
  instructions?: string | null;
  status: RequestStatus;
  assignedTo?: Id | null;
  reason?: string | null;
  statusHistory: StatusChange[];
  completedAt?: Date | null;
  scheduledFor?: Date | null;
  seenAt?: Date | null;
  seenBy?: Id | null;
  createdAt: Date;
  updatedAt: Date;
}

// ---------------------------------------------------------------------------------------------- DTO

async function userNames(ids: Id[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.map(String))];
  if (unique.length === 0) return new Map();
  const users = await User.find({ _id: { $in: unique } }).select('fullName').lean<{ _id: Id; fullName: string }[]>();
  return new Map(users.map((u) => [String(u._id), u.fullName]));
}

export async function toTeaRequestDtos(viewer: AuthContext, docs: TeaRequestLike[]) {
  const names = await userNames(
    docs.flatMap((d) => [...d.statusHistory.map((h) => h.by), ...(d.assignedTo ? [d.assignedTo] : []), ...(d.seenBy ? [d.seenBy] : [])]),
  );
  const me = String(viewer.user._id);
  return docs.map((d) => ({
    id: String(d._id),
    requestNo: d.requestNo,
    status: d.status,
    items: d.items.map((i) => ({ teaItemId: String(i.teaItemId), name: i.name, ...(i.nameI18n ? { nameI18n: { ...(i.nameI18n.si ? { si: i.nameI18n.si } : {}), ...(i.nameI18n.ta ? { ta: i.nameI18n.ta } : {}) } } : {}), quantity: i.quantity })),
    instructions: d.instructions ?? undefined,
    requester: {
      id: String(d.requestedBy),
      fullName: d.requester.fullName,
      employeeId: d.requester.employeeId,
      department: { id: String(d.requester.departmentId), name: d.requester.departmentName },
    },
    assignedTo: d.assignedTo ? { id: String(d.assignedTo), fullName: names.get(String(d.assignedTo)) ?? 'Former user' } : undefined,
    reason: d.reason ?? undefined,
    statusHistory: d.statusHistory.map((h) => ({
      from: h.from ?? null,
      to: h.to,
      at: h.at,
      by: { id: String(h.by), fullName: names.get(String(h.by)) ?? 'Former user' },
      reason: h.reason ?? undefined,
    })),
    canCancel:
      String(d.requestedBy) === me &&
      viewer.permissions.has('CANCEL_OWN_REQUEST') &&
      findTransition(d.status, 'CANCELLED')?.actor === 'requester',
    completedAt: d.completedAt ?? undefined,
    scheduledFor: d.scheduledFor ?? null,
    // Seen receipt (docs/order-seen.md): when a tea maker first had the order on screen.
    seenAt: d.seenAt ?? null,
    seenBy: d.seenBy ? { id: String(d.seenBy), fullName: names.get(String(d.seenBy)) ?? 'Former user' } : undefined,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  }));
}

async function toDto(viewer: AuthContext, doc: TeaRequestLike) {
  const [dto] = await toTeaRequestDtos(viewer, [doc]);
  return dto!;
}

// ----------------------------------------------------------------------------------------- realtime

const requestEvent = (d: TeaRequestLike): TeaRequestEvent => ({
  eventId: randomUUID(),
  at: d.updatedAt.toISOString(),
  requestId: String(d._id),
  requestNo: d.requestNo,
  status: d.status,
  version: d.statusHistory.length,
  scheduledFor: d.scheduledFor ? d.scheduledFor.toISOString() : null,
  seenAt: d.seenAt ? d.seenAt.toISOString() : null,
});

/** After commit: tell the tea queue and the requester (their other tabs) that the request changed. */
function publishRequest(d: TeaRequestLike, event: string) {
  const payload = requestEvent(d);
  realtime().toQueue(event, payload);
  realtime().toUser(String(d.requestedBy), event, payload);
}

const itemsText = (items: { name: string; nameI18n?: LocalizedExtras | null; quantity: number }[], lang: Language) =>
  items.map((i) => `${i.quantity} × ${getLocalizedText(i.name, i.nameI18n, lang)}`).join(', ');

function statusMessage(d: TeaRequestLike, actorName: string): ((lang: Language) => NotificationMessageInput) | null {
  if (d.status !== 'ACCEPTED' && d.status !== 'PREPARING' && d.status !== 'READY' && d.status !== 'DELIVERED' && d.status !== 'REJECTED') return null;
  const status = d.status;
  return (lang) => ({ kind: 'REQUEST_STATUS', status, requestNo: d.requestNo, actor: actorName, items: itemsText(d.items, lang), reason: d.reason ?? undefined });
}

// ------------------------------------------------------------------------------------------- create

const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
/** API messages are English; the web app checks the same rule first and shows it in the user's language. */
const SCHEDULE_PROBLEM_TEXT: Record<ScheduleProblem, (o: OfficeHours) => string> = {
  NOT_TODAY: () => 'Choose a time later today.',
  TOO_SOON: () => `Choose a time at least ${SCHEDULE_RULES.minLeadMinutes} minutes from now, or order as soon as possible.`,
  OUTSIDE_HOURS: (o) => `Choose a time between ${hh(o.startHour)} and ${hh(o.endHour)}.`,
};

const sameItems = (a: { teaItemId: Id; quantity: number }[], b: { teaItemId: string; quantity: number }[]) => {
  if (a.length !== b.length) return false;
  const key = (id: string, q: number) => `${id.toLowerCase()}:${q}`;
  const left = new Set(a.map((i) => key(String(i.teaItemId), i.quantity)));
  return b.every((i) => left.has(key(i.teaItemId, i.quantity)));
};

/**
 * Creates a request for the caller. Runs in a transaction that first bumps a per-user guard document,
 * so two submissions from the same user at the same moment are serialised: the second one re-runs
 * after the first commits and then sees it (open-request limit and duplicate check stay correct).
 */
export async function createTeaRequest(actor: AuthContext, input: CreateTeaRequestInput) {
  const userId = actor.user._id;
  // A preferred time must be later today, in office hours (office time zone from settings).
  const settings = await getSettings();
  const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : null;
  if (scheduledFor) {
    scheduledFor.setSeconds(0, 0);
    const office = { timeZone: settings.officeTimeZone, startHour: settings.officeStartHour, endHour: settings.officeEndHour };
    const problem = scheduleProblem(scheduledFor, new Date(), office);
    if (problem) throw badRequest(SCHEDULE_PROBLEM_TEXT[problem](office), [{ path: 'scheduledFor', message: problem }]);
  }
  const doc = await inTransaction(async () => {
    await Counter.updateOne({ _id: `request-guard:${String(userId)}` }, { $inc: { seq: 1 } }, { upsert: true });

    // 1. Menu checks: every item exists, is on the menu, available, and within its quantity limit.
    const ids = input.items.map((i) => i.teaItemId);
    const menu = await TeaItem.find({ _id: { $in: ids } })
      .select('name nameI18n isActive isAvailable maxQuantityPerRequest')
      .lean<{ _id: Id; name: string; nameI18n?: LocalizedExtras | null; isActive: boolean; isAvailable: boolean; maxQuantityPerRequest: number }[]>();
    const byId = new Map(menu.map((m) => [String(m._id), m]));
    const unavailable: ErrorDetail[] = [];
    const tooMany: ErrorDetail[] = [];
    input.items.forEach((line, i) => {
      const item = byId.get(line.teaItemId.toLowerCase());
      if (!item || !item.isActive) {
        unavailable.push({ path: `items.${i}.teaItemId`, message: 'This item is not on the menu.' });
      } else if (!item.isAvailable) {
        unavailable.push({ path: `items.${i}.teaItemId`, message: `${item.name} is not available right now.` });
      } else if (line.quantity > item.maxQuantityPerRequest) {
        tooMany.push({ path: `items.${i}.quantity`, message: `At most ${item.maxQuantityPerRequest} ${item.name} per request.` });
      }
    });
    if (unavailable.length > 0) {
      throw new AppError(409, 'ITEM_UNAVAILABLE', unavailable.map((d) => d.message).join(' '), unavailable);
    }
    if (tooMany.length > 0) throw badRequest(tooMany.map((d) => d.message).join(' '), tooMany);

    // 2. Accidental duplicate (double submit) of the same order within a short window.
    // The same drinks for a different time are a separate order, not a duplicate.
    const recent = await TeaRequest.find({
      requestedBy: userId,
      status: 'PENDING',
      createdAt: { $gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
    })
      .select('requestNo items scheduledFor')
      .lean<{ requestNo: number; items: { teaItemId: Id; quantity: number }[]; scheduledFor?: Date | null }[]>();
    const duplicate = recent.find(
      (r) => sameItems(r.items, input.items) && (r.scheduledFor?.getTime() ?? null) === (scheduledFor?.getTime() ?? null),
    );
    if (duplicate) {
      throw new AppError(
        409,
        'DUPLICATE_REQUEST',
        `You placed the same order a moment ago (#${duplicate.requestNo}). Wait a minute or change the order.`,
      );
    }

    // 3. Open-request limit from system settings.
    const limits = await Setting.findById(GLOBAL_SETTINGS_ID).select('maxOpenRequestsPerUser').lean();
    const limit = limits?.maxOpenRequestsPerUser ?? DEFAULT_SETTINGS.maxOpenRequestsPerUser;
    const open = await TeaRequest.countDocuments({ requestedBy: userId, status: { $in: OPEN_STATUSES } });
    if (open >= limit) {
      throw new AppError(
        409,
        'OPEN_REQUEST_LIMIT',
        `You already have ${open} open request${open === 1 ? '' : 's'} (limit ${limit}). Wait for one to be delivered or cancel one.`,
      );
    }

    // 4. Snapshot the requester and item names so history stays readable after later edits.
    const department = await Department.findById(actor.user.departmentId).select('name').lean();
    if (!department) throw badRequest('Your account has no department. Ask an administrator to set one.');
    const now = new Date();
    const [created] = await TeaRequest.create([
      {
        requestNo: await nextSequence(TEA_REQUEST_COUNTER),
        requestedBy: userId,
        requester: {
          fullName: actor.user.fullName,
          employeeId: actor.user.employeeId,
          departmentId: department._id,
          departmentName: department.name,
        },
        items: input.items.map((line) => ({
          teaItemId: line.teaItemId,
          name: byId.get(line.teaItemId.toLowerCase())!.name,
          ...(byId.get(line.teaItemId.toLowerCase())!.nameI18n ? { nameI18n: byId.get(line.teaItemId.toLowerCase())!.nameI18n } : {}),
          quantity: line.quantity,
        })),
        instructions: input.instructions,
        scheduledFor,
        // Already inside the reminder window: the "new request for HH:MM" alert is the reminder.
        dueReminderSentAt:
          scheduledFor && scheduledFor.getTime() - now.getTime() <= SCHEDULE_RULES.reminderMinutes * 60_000 ? now : null,
        status: 'PENDING',
        statusHistory: [{ from: null, to: 'PENDING', by: userId, at: now }],
      },
    ]);
    const saved = created!.toObject() as unknown as TeaRequestLike;

    // 5. Persist a "new request" notification for every tea maker (same transaction).
    const operators = (await queueOperatorIds()).filter((id) => String(id) !== String(userId));
    const time = saved.scheduledFor ? formatOfficeTime(saved.scheduledFor, settings.officeTimeZone) : undefined;
    const notes = await createNotifications(
      operators.map((recipientId) => ({
        recipientId,
        type: 'REQUEST_CREATED' as const,
        requestId: saved._id,
        status: 'PENDING' as const,
        time,
        message: (lang: Language) => ({
          kind: 'REQUEST_CREATED' as const,
          requestNo: saved.requestNo,
          requester: saved.requester.fullName,
          department: saved.requester.departmentName,
          items: itemsText(saved.items, lang),
          time,
        }),
      })),
    );
    return { saved, notes };
  });
  publishRequest(doc.saved, REALTIME_EVENTS.requestCreated);
  publishNotifications(doc.notes);
  return toDto(actor, doc.saved);
}

// --------------------------------------------------------------------------------------------- read

export interface TeaRequestListQuery {
  page: number;
  pageSize: number;
  scope: 'mine' | 'all';
  status?: RequestStatus[] | undefined;
  from?: string | undefined;
  to?: string | undefined;
  departmentId?: string | undefined;
  requestedBy?: string | undefined;
  search?: string | undefined;
  sort: string;
}

export async function listTeaRequests(actor: AuthContext, q: TeaRequestListQuery) {
  const filter: Record<string, unknown> = {};
  if (q.scope === 'mine') {
    if (!actor.permissions.has('VIEW_OWN_REQUESTS')) throw forbidden();
    if (q.departmentId || q.requestedBy) throw badRequest('departmentId and requestedBy filters need scope=all.');
    filter.requestedBy = actor.user._id;
  } else {
    if (!actor.permissions.has('VIEW_ALL_REQUESTS')) throw forbidden();
    if (q.departmentId) filter['requester.departmentId'] = q.departmentId;
    if (q.requestedBy) filter.requestedBy = q.requestedBy;
  }
  if (q.status?.length) filter.status = { $in: q.status };
  if (q.from || q.to) {
    filter.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
  }
  if (q.search) {
    const number = /^#?(\d{1,9})$/.exec(q.search);
    const pattern = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = [
      ...(number ? [{ requestNo: Number(number[1]) }] : []),
      { 'requester.fullName': pattern },
      { 'requester.employeeId': pattern },
      { 'items.name': pattern },
    ];
  }
  const [docs, total] = await Promise.all([
    TeaRequest.find(filter)
      .sort(sortSpec(q.sort))
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .lean<TeaRequestLike[]>(),
    TeaRequest.countDocuments(filter),
  ]);
  return page(await toTeaRequestDtos(actor, docs), total, q);
}

/** Owners with VIEW_OWN_REQUESTS, or anyone with VIEW_ALL_REQUESTS. Others get 404 (no existence leak). */
async function loadVisible(actor: AuthContext, id: string): Promise<TeaRequestLike> {
  const doc = await TeaRequest.findById(id).lean<TeaRequestLike>();
  const isOwner = doc && String(doc.requestedBy) === String(actor.user._id);
  if (!doc || !((isOwner && actor.permissions.has('VIEW_OWN_REQUESTS')) || actor.permissions.has('VIEW_ALL_REQUESTS'))) {
    throw notFound('Tea request');
  }
  return doc;
}

export async function getTeaRequest(actor: AuthContext, id: string) {
  return toDto(actor, await loadVisible(actor, id));
}

// ------------------------------------------------------------------------------------------- cancel

/** The requester cancels their own request; allowed transitions come from the shared status machine. */
export async function cancelTeaRequest(actor: AuthContext, id: string, reason: string | undefined) {
  const current = await loadVisible(actor, id);
  if (String(current.requestedBy) !== String(actor.user._id)) {
    throw forbidden('Only the employee who placed a request can cancel it.');
  }
  const rule = findTransition(current.status, 'CANCELLED');
  if (!rule || rule.actor !== 'requester') {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `This request is ${current.status.toLowerCase()} and can no longer be cancelled.`,
    );
  }
  if (!actor.permissions.has(rule.permission)) throw forbidden();

  const now = new Date();
  // Conditional on the status we checked: if the tea maker moved it meanwhile, nothing is changed.
  const updated = await TeaRequest.findOneAndUpdate(
    { _id: id, requestedBy: actor.user._id, status: current.status },
    {
      $set: { status: 'CANCELLED', completedAt: now, ...(reason ? { reason } : {}) },
      $push: { statusHistory: { from: current.status, to: 'CANCELLED', by: actor.user._id, at: now, ...(reason ? { reason } : {}) } },
    },
    { returnDocument: 'after', runValidators: true },
  ).lean<TeaRequestLike>();
  if (!updated) {
    throw new AppError(409, 'STALE_STATE', 'This request was just updated by the tea shop. Refresh to see its status.');
  }
  publishRequest(updated, REALTIME_EVENTS.requestUpdated);
  return toDto(actor, updated);
}

// ----------------------------------------------------------------------------------- tea shop queue

/**
 * A queue operator (tea maker) moves a request along the status machine. The client sends the status it
 * saw (`expectedStatus`); the update is conditional on it, so two tea makers acting on the same request
 * cannot both succeed and nothing is applied to a request that changed in the meantime.
 */
export async function updateTeaRequestStatus(actor: AuthContext, id: string, input: UpdateTeaRequestStatusInput) {
  const current = await TeaRequest.findById(id).lean<TeaRequestLike>();
  if (!current) throw notFound('Tea request');
  if (current.status !== input.expectedStatus) {
    throw new AppError(
      409,
      'STALE_STATE',
      `Request #${current.requestNo} is already ${current.status.toLowerCase()}. The list has been refreshed.`,
    );
  }
  const rule = findTransition(current.status, input.status);
  if (!rule || rule.actor !== 'queue') {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `A ${current.status.toLowerCase()} request cannot be marked ${input.status.toLowerCase()}.`,
    );
  }
  if (!actor.permissions.has(rule.permission)) throw forbidden();

  const now = new Date();
  const reason = input.reason || undefined;
  const set: Record<string, unknown> = { status: input.status };
  if (input.status === 'ACCEPTED') set.assignedTo = actor.user._id;
  if (input.status === 'REJECTED') set.reason = reason;
  if (isTerminal(input.status)) set.completedAt = now;

  // The status change and the requester's notification commit together.
  const { updated, notes } = await inTransaction(async () => {
    // Acting on an order means the shop has seen it; the first sighting stays if there was one. Only someone who
    // counts as the tea shop leaves the Seen receipt (an administrator acting on it does not).
    if (countsAsTeaShop(actor.permissions)) await TeaRequest.updateOne({ _id: id, status: current.status, seenAt: null }, { $set: { seenAt: now, seenBy: actor.user._id } });
    const doc = await TeaRequest.findOneAndUpdate(
      { _id: id, status: current.status },
      {
        $set: set,
        $push: { statusHistory: { from: current.status, to: input.status, by: actor.user._id, at: now, ...(reason ? { reason } : {}) } },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean<TeaRequestLike>();
    if (!doc) {
      throw new AppError(409, 'STALE_STATE', `Request #${current.requestNo} was just updated by someone else. The list has been refreshed.`);
    }
    const message = String(doc.requestedBy) === String(actor.user._id) ? null : statusMessage(doc, actor.user.fullName);
    const saved = message
      ? await createNotifications([
          { recipientId: doc.requestedBy, type: 'REQUEST_STATUS_CHANGED', requestId: doc._id, status: doc.status, message },
        ])
      : [];
    return { updated: doc, notes: saved };
  });
  publishRequest(updated, REALTIME_EVENTS.requestUpdated);
  publishNotifications(notes);
  return toDto(actor, updated);
}

// --------------------------------------------------------------------------------------------- seen

/**
 * A tea maker has the order in front of them: opened from the phone notification, opened in the app, or
 * shown on the board. Only the first sighting is kept, and only while the order is open; the requester's
 * screen turns from "Unseen" to "Seen" live (docs/order-seen.md). With `open`, a waiting order is also
 * accepted (shown to the requester as "Done"). Idempotent: a repeat changes nothing.
 */
export async function markTeaRequestSeen(actor: AuthContext, id: string, _input: MarkTeaRequestSeenInput = {}) {
  // Only the tea shop's own sighting counts. An administrator who can see the queue is not the tea shop, so
  // their views change nothing for the employee (docs/order-seen.md#who-counts-as-the-tea-shop).
  if (!countsAsTeaShop(actor.permissions)) {
    const doc = await TeaRequest.findById(id).lean<TeaRequestLike>();
    if (!doc) throw notFound('Tea request');
    return { request: await toDto(actor, doc), changed: false, accepted: false };
  }
  // Seen and Done go together (docs/order-seen.md): the tea shop seeing a waiting order accepts it in the
  // same step, so the requester never sees "Seen" next to "Waiting". It goes through the normal status
  // change, so the permission check, the history entry, the requester's notification and the live update
  // are the same as an Accept. Someone who may see the queue but not accept orders leaves no receipt.
  // `open` in the body is still accepted from older pages; it no longer changes anything.
  if (!actor.permissions.has('ACCEPT_TEA_REQUEST')) {
    const doc = await TeaRequest.findById(id).lean<TeaRequestLike>();
    if (!doc) throw notFound('Tea request');
    return { request: await toDto(actor, doc), changed: false, accepted: false };
  }
  {
    const current = await TeaRequest.findById(id).select('status').lean<{ status: RequestStatus }>();
    if (!current) throw notFound('Tea request');
    if (current.status === 'PENDING') {
      try {
        const request = await updateTeaRequestStatus(actor, id, { status: 'ACCEPTED', expectedStatus: 'PENDING', reason: undefined });
        return { request, changed: true, accepted: true };
      } catch (err) {
        // Accepted by another tea maker, rejected or cancelled a moment ago: only the Seen receipt is left to
        // record (and only on an order that is still open, so never next to "Waiting").
        if (!(err instanceof AppError && err.status === 409)) throw err;
      }
    }
  }
  const now = new Date();
  const updated = await TeaRequest.findOneAndUpdate(
    // Already accepted (by another tea maker a moment ago, or by an administrator): just the receipt.
    { _id: id, seenAt: null, status: { $in: OPEN_STATUSES.filter((s) => s !== 'PENDING') } },
    { $set: { seenAt: now, seenBy: actor.user._id } },
    { returnDocument: 'after' },
  ).lean<TeaRequestLike>();
  if (updated) {
    const payload = requestEvent(updated);
    realtime().toUser(String(updated.requestedBy), REALTIME_EVENTS.requestSeen, payload);
    realtime().toQueue(REALTIME_EVENTS.requestSeen, payload);
    return { request: await toDto(actor, updated), changed: true, accepted: false };
  }
  const doc = await TeaRequest.findById(id).lean<TeaRequestLike>();
  if (!doc) throw notFound('Tea request');
  return { request: await toDto(actor, doc), changed: false, accepted: false };
}
