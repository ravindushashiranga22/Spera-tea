import type { CreateRoleInput, PermissionCode } from '@spera-tea/shared';
import { realtime } from '../realtime/hub.js';
import type { Request } from 'express';
import { Types } from 'mongoose';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { escapeRegex, page } from '../lib/query.js';
import { CASE_INSENSITIVE, Role, User } from '../models/index.js';
import { audit, diff } from './audit.js';
import type { AuthContext } from './authContext.js';
import { toEmployeeDtos, toRoleDto } from './dto.js';
import { assertCanGrant, assertDominates, inTransaction, withAdminGuard } from './rbac.js';

async function userCounts(roleIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const rows = await User.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { roleIds: { $in: roleIds } } },
    { $unwind: '$roleIds' },
    { $match: { roleIds: { $in: roleIds } } },
    { $group: { _id: '$roleIds', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

export async function listRoles(q: { page: number; pageSize: number; search?: string | undefined; isActive?: boolean | undefined }) {
  const filter: Record<string, unknown> = {
    ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
    ...(q.search ? { name: new RegExp(escapeRegex(q.search), 'i') } : {}),
  };
  const [roles, total] = await Promise.all([
    Role.find(filter).collation(CASE_INSENSITIVE).sort({ name: 1, _id: 1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    Role.countDocuments(filter),
  ]);
  const counts = await userCounts(roles.map((r) => r._id));
  return page(roles.map((r) => toRoleDto(r, counts.get(String(r._id)) ?? 0)), total, q);
}

async function findRoleOr404(id: string) {
  const role = await Role.findById(id).lean();
  if (!role) throw notFound('Role');
  return role;
}

export async function getRole(id: string) {
  const role = await findRoleOr404(id);
  const counts = await userCounts([role._id]);
  return toRoleDto(role, counts.get(String(role._id)) ?? 0);
}

export async function createRole(actor: AuthContext, input: CreateRoleInput, req: Request) {
  if (input.permissionCodes.length > 0) {
    if (!actor.permissions.has('MANAGE_PERMISSIONS')) {
      throw forbidden('Giving a role privileges requires the “Adjust role privileges” privilege.');
    }
    assertCanGrant(actor.permissions, input.permissionCodes);
  }
  const role = await inTransaction(async () => {
    const [created] = await Role.create([{ ...input, isActive: true, isSystem: false }]);
    await audit(req, {
      actorId: actor.user._id,
      action: 'ROLE_CREATED',
      targetType: 'role',
      targetId: String(created!._id),
      changes: { name: input.name, permissionCodes: input.permissionCodes },
    });
    return created!;
  });
  return toRoleDto(role.toObject(), 0);
}

export async function updateRole(
  actor: AuthContext,
  id: string,
  input: {
    name?: string | undefined;
    description?: string | undefined;
    isActive?: boolean | undefined;
    selfRegistration?: boolean | undefined;
  },
  req: Request,
) {
  const before = await findRoleOr404(id);
  assertDominates(actor.permissions, before.permissionCodes, 'a role');
  const updated = await withAdminGuard(async () => {
    const doc = await Role.findByIdAndUpdate(id, { $set: input }, { returnDocument: 'after', runValidators: true }).lean();
    await audit(req, {
      actorId: actor.user._id,
      action: 'ROLE_UPDATED',
      targetType: 'role',
      targetId: id,
      changes: diff({ ...before }, { ...input }),
    });
    return doc!;
  });
  realtime().revalidateAll();
  return getRole(String(updated._id));
}

export async function setRolePermissions(actor: AuthContext, id: string, codes: PermissionCode[], req: Request) {
  const before = await findRoleOr404(id);
  const current = new Set(before.permissionCodes);
  const next = new Set<string>(codes);
  const changed = [...new Set([...current, ...next])].filter((c) => current.has(c) !== next.has(c));
  // Adding or removing a permission the actor does not hold is refused (grant ceiling).
  assertCanGrant(actor.permissions, changed);
  if (changed.length === 0) return getRole(id);

  await withAdminGuard(async () => {
    await Role.updateOne({ _id: id }, { $set: { permissionCodes: [...next] } }, { runValidators: true });
    await audit(req, {
      actorId: actor.user._id,
      action: 'ROLE_PERMISSIONS_CHANGED',
      targetType: 'role',
      targetId: id,
      changes: {
        added: [...next].filter((c) => !current.has(c)),
        removed: [...current].filter((c) => !next.has(c)),
      },
    });
  });
  realtime().revalidateAll();
  return getRole(id);
}

export async function listRoleUsers(id: string, q: { page: number; pageSize: number }) {
  await findRoleOr404(id);
  const filter = { roleIds: new Types.ObjectId(id) };
  const [users, total] = await Promise.all([
    User.find(filter).sort({ fullName: 1, _id: 1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    User.countDocuments(filter),
  ]);
  return page(await toEmployeeDtos(users), total, q);
}

export async function deleteRole(actor: AuthContext, id: string, req: Request) {
  const role = await findRoleOr404(id);
  assertDominates(actor.permissions, role.permissionCodes, 'a role');
  await inTransaction(async () => {
    const holders = await User.countDocuments({ roleIds: role._id });
    if (holders > 0) {
      throw conflict(`This role is assigned to ${holders} employee(s). Reassign them or deactivate the role instead.`);
    }
    await Role.deleteOne({ _id: role._id });
    await audit(req, { actorId: actor.user._id, action: 'ROLE_DELETED', targetType: 'role', targetId: id, changes: { name: role.name } });
  });
}
