import type { Request } from 'express';
import type { Types } from 'mongoose';
import { AuditLog } from '../models/index.js';

export interface AuditEntry {
  actorId: Types.ObjectId | null;
  action: string;
  targetType?: string;
  targetId?: string;
  /** Field-level changes. Never include passwords, hashes or tokens. */
  changes?: Record<string, unknown>;
}

/** Writes an audit entry. Inside `connection.transaction()` it joins the transaction automatically. */
export async function audit(req: Request | undefined, entry: AuditEntry): Promise<void> {
  await AuditLog.create([
    {
      ...entry,
      ip: req?.ip?.slice(0, 64),
      userAgent: req?.get('user-agent')?.slice(0, 300),
    },
  ]);
}

/** `{field: {from, to}}` for fields that actually changed. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    const a = before[key];
    const b = after[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) out[key] = { from: a ?? null, to: b ?? null };
  }
  return out;
}
