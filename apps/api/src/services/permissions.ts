import { PERMISSION_CATALOG, isPermissionCode, permissionTitle } from '@spera-tea/shared';
import type { Request } from 'express';
import { notFound } from '../lib/errors.js';
import { Permission } from '../models/index.js';
import { audit } from './audit.js';
import type { AuthContext } from './authContext.js';
import { inTransaction } from './rbac.js';

const order = new Map(PERMISSION_CATALOG.map((p, i) => [p.code as string, i]));

/** Catalog permissions only (unknown legacy codes in the database are hidden; they grant nothing). */
export async function listPermissions() {
  const docs = await Permission.find({ code: { $in: PERMISSION_CATALOG.map((p) => p.code) } }).lean();
  return docs
    .map((p) => ({ code: p.code, title: permissionTitle(p.code), group: p.group, description: p.description }))
    .sort((a, b) => (order.get(a.code) ?? 0) - (order.get(b.code) ?? 0));
}

export async function updatePermissionDescription(actor: AuthContext, code: string, description: string, req: Request) {
  if (!isPermissionCode(code)) throw notFound('Permission');
  return inTransaction(async () => {
    const before = await Permission.findOneAndUpdate({ code }, { $set: { description } }, { runValidators: true }).lean();
    if (!before) throw notFound('Permission');
    await audit(req, {
      actorId: actor.user._id,
      action: 'PERMISSION_DESCRIPTION_CHANGED',
      targetType: 'permission',
      targetId: code,
      changes: { description: { from: before.description, to: description } },
    });
    return { code, title: permissionTitle(code), group: before.group, description };
  });
}
