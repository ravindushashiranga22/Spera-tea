import type { CreateEmployeeInput, UpdateEmployeeInput, UserStatus } from '@spera-tea/shared';
import type { Request } from 'express';
import { Types } from 'mongoose';
import { removeAllPushSubscriptions } from './push.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { page, searchFilter, sortSpec } from '../lib/query.js';
import { Department, Role, User } from '../models/index.js';
import { audit, diff } from './audit.js';
import type { AuthContext } from './authContext.js';
import { permissionsOfUser } from './authContext.js';
import { toEmployeeDto, toEmployeeDtos } from './dto.js';
import { freeEmployeeId } from './employeeIds.js';
import { generateTemporaryPassword, type PasswordHasher } from './passwords.js';
import { assertCanGrant, assertDominates, inTransaction, withAdminGuard } from './rbac.js';
import { realtime } from '../realtime/hub.js';
import { revokeUserSessions } from './sessions.js';

export interface EmployeeListQuery {
  page: number;
  pageSize: number;
  search?: string | undefined;
  departmentId?: string | undefined;
  roleId?: string | undefined;
  status?: UserStatus | undefined;
  sort: string;
}

export async function listEmployees(q: EmployeeListQuery) {
  const filter: Record<string, unknown> = {
    ...(q.departmentId ? { departmentId: new Types.ObjectId(q.departmentId) } : {}),
    ...(q.roleId ? { roleIds: new Types.ObjectId(q.roleId) } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...searchFilter(q.search, ['fullName', 'email', 'employeeId']),
  };
  const [users, total] = await Promise.all([
    User.find(filter).sort(sortSpec(q.sort)).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    User.countDocuments(filter),
  ]);
  return page(await toEmployeeDtos(users), total, q);
}

async function findUserOr404(id: string) {
  const user = await User.findById(id).lean();
  if (!user) throw notFound('Employee');
  return user;
}

export async function getEmployee(id: string) {
  return toEmployeeDto(await findUserOr404(id));
}

async function assertActiveDepartment(departmentId: string): Promise<void> {
  const exists = await Department.exists({ _id: departmentId, isActive: true });
  if (!exists) throw badRequest('Choose an active department.', [{ path: 'departmentId', message: 'Department not found or inactive' }]);
}

async function loadRolesOrFail(roleIds: readonly string[]) {
  const roles = await Role.find({ _id: { $in: roleIds } }).select('name isActive permissionCodes').lean();
  if (roles.length !== roleIds.length) {
    throw badRequest('One or more roles do not exist.', [{ path: 'roleIds', message: 'Unknown role' }]);
  }
  return roles;
}

/** Actor may manage the target only if the target holds no permission the actor lacks. */
async function assertCanManageUser(actor: AuthContext, targetId: string): Promise<void> {
  assertDominates(actor.permissions, await permissionsOfUser(targetId), 'an employee');
}

export async function createEmployee(actor: AuthContext, input: CreateEmployeeInput, hasher: PasswordHasher, req: Request) {
  if (input.roleIds.length > 0) {
    if (!actor.permissions.has('MANAGE_ROLES')) throw forbidden('Assigning roles requires the “Manage roles” privilege.');
    const roles = await loadRolesOrFail(input.roleIds);
    assertCanGrant(actor.permissions, roles.flatMap((r) => r.permissionCodes));
  }
  await assertActiveDepartment(input.departmentId);

  const employeeId = input.employeeId ?? (await freeEmployeeId('EMP'));
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hasher.hash(temporaryPassword);
  const user = await inTransaction(async () => {
    const [created] = await User.create([{ ...input, employeeId, passwordHash, mustChangePassword: true, status: 'ACTIVE' }]);
    await audit(req, {
      actorId: actor.user._id,
      action: 'EMPLOYEE_CREATED',
      targetType: 'user',
      targetId: String(created!._id),
      changes: { employeeId, email: input.email, departmentId: input.departmentId, roleIds: input.roleIds },
    });
    return created!;
  });
  return { employee: await toEmployeeDto(user.toObject()), temporaryPassword };
}

export async function updateEmployee(actor: AuthContext, id: string, input: UpdateEmployeeInput, req: Request) {
  const before = await findUserOr404(id);
  await assertCanManageUser(actor, id);
  if (input.departmentId && input.departmentId !== String(before.departmentId)) {
    await assertActiveDepartment(input.departmentId);
  }
  const updated = await inTransaction(async () => {
    const doc = await User.findByIdAndUpdate(id, { $set: input }, { returnDocument: 'after', runValidators: true }).lean();
    if (!doc) throw notFound('Employee');
    const changes = diff(
      { ...before, departmentId: String(before.departmentId) },
      { ...input },
    );
    await audit(req, { actorId: actor.user._id, action: 'EMPLOYEE_UPDATED', targetType: 'user', targetId: id, changes });
    return doc;
  });
  return toEmployeeDto(updated);
}

export async function setEmployeeStatus(actor: AuthContext, id: string, status: UserStatus, req: Request) {
  if (String(actor.user._id) === id) throw forbidden('You cannot change your own account status.');
  const before = await findUserOr404(id);
  await assertCanManageUser(actor, id);
  if (before.status === status) return toEmployeeDto(before);
  if (status === 'ACTIVE' && !before.departmentId) {
    throw badRequest('Set a department before approving this account.', [{ path: 'departmentId', message: 'Department required' }]);
  }

  const updated = await withAdminGuard(async () => {
    const doc = await User.findByIdAndUpdate(id, { $set: { status }, $inc: { authVersion: 1 } }, { returnDocument: 'after' }).lean();
    await audit(req, {
      actorId: actor.user._id,
      action:
        before.status === 'PENDING'
          ? status === 'ACTIVE' ? 'EMPLOYEE_APPROVED' : 'EMPLOYEE_REJECTED'
          : status === 'ACTIVE' ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED',
      targetType: 'user',
      targetId: id,
      changes: { status: { from: before.status, to: status } },
    });
    return doc!;
  });
  if (status === 'INACTIVE') {
    await revokeUserSessions(id);
    // A deactivated account gets no more phone notifications.
    await removeAllPushSubscriptions(new Types.ObjectId(id));
  }
  return toEmployeeDto(updated);
}

export async function setEmployeeRoles(actor: AuthContext, id: string, roleIds: string[], req: Request) {
  if (String(actor.user._id) === id) throw forbidden('You cannot change your own roles.');
  const before = await findUserOr404(id);
  await assertCanManageUser(actor, id);

  const current = new Set(before.roleIds.map(String));
  const next = new Set(roleIds.map((r) => r.toLowerCase()));
  const changed = [...new Set([...current, ...next])].filter((r) => current.has(r) !== next.has(r));
  if (changed.length === 0) return toEmployeeDto(before);

  await loadRolesOrFail(roleIds);
  const changedRoles = await Role.find({ _id: { $in: changed } }).select('permissionCodes').lean();
  assertCanGrant(actor.permissions, changedRoles.flatMap((r) => r.permissionCodes));

  const updated = await withAdminGuard(async () => {
    const doc = await User.findByIdAndUpdate(
      id,
      { $set: { roleIds: [...next].map((r) => new Types.ObjectId(r)) }, $inc: { authVersion: 1 } },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    await audit(req, {
      actorId: actor.user._id,
      action: 'EMPLOYEE_ROLES_CHANGED',
      targetType: 'user',
      targetId: id,
      changes: { roleIds: { from: [...current], to: [...next] } },
    });
    return doc!;
  });
  // Open sockets pick up the new permissions (e.g. join or leave the tea queue) right away.
  realtime().revalidateUser(id);
  return toEmployeeDto(updated);
}

export async function resetEmployeePassword(actor: AuthContext, id: string, hasher: PasswordHasher, req: Request) {
  if (String(actor.user._id) === id) throw forbidden('Use "Change password" to change your own password.');
  await findUserOr404(id);
  await assertCanManageUser(actor, id);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hasher.hash(temporaryPassword);
  await inTransaction(async () => {
    await User.updateOne({ _id: id }, { $set: { passwordHash, mustChangePassword: true }, $inc: { authVersion: 1 } });
    await audit(req, { actorId: actor.user._id, action: 'EMPLOYEE_PASSWORD_RESET', targetType: 'user', targetId: id });
  });
  await revokeUserSessions(id);
  return { temporaryPassword };
}
