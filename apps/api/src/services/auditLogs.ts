import type { AuditLogDto } from '@spera-tea/shared';
import type { Types } from 'mongoose';
import { page } from '../lib/query.js';
import { AuditLog, User } from '../models/index.js';

interface AuditLike {
  _id: Types.ObjectId;
  actorId: Types.ObjectId | null;
  action: string;
  targetType?: string;
  targetId?: string;
  changes?: Record<string, unknown>;
  ip?: string;
  createdAt: Date;
}

export async function listAuditLogs(q: {
  page: number;
  pageSize: number;
  action?: string | undefined;
  actorId?: string | undefined;
  targetType?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}) {
  const createdAt: Record<string, Date> = {};
  if (q.from) createdAt.$gte = new Date(q.from);
  if (q.to) createdAt.$lte = new Date(q.to);
  const filter = {
    ...(q.action ? { action: q.action } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.targetType ? { targetType: q.targetType } : {}),
    ...(Object.keys(createdAt).length ? { createdAt } : {}),
  };
  const [docs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean<AuditLike[]>(),
    AuditLog.countDocuments(filter),
  ]);
  const actorIds = [...new Set(docs.flatMap((d) => (d.actorId ? [String(d.actorId)] : [])))];
  const names = new Map(
    (await User.find({ _id: { $in: actorIds } }).select('fullName').lean<{ _id: Types.ObjectId; fullName: string }[]>()).map((u) => [
      String(u._id),
      u.fullName,
    ]),
  );
  const items: AuditLogDto[] = docs.map((d) => ({
    id: String(d._id),
    action: d.action,
    actor: d.actorId ? { id: String(d.actorId), fullName: names.get(String(d.actorId)) ?? 'Former user' } : null,
    ...(d.targetType ? { targetType: d.targetType } : {}),
    ...(d.targetId ? { targetId: d.targetId } : {}),
    ...(d.changes ? { changes: d.changes } : {}),
    ...(d.ip ? { ip: d.ip } : {}),
    createdAt: d.createdAt.toISOString(),
  }));
  return page(items, total, q);
}

/** Distinct action names, for the filter drop-down. */
export async function listAuditActions(): Promise<string[]> {
  return ((await AuditLog.distinct('action')) as string[]).sort();
}
