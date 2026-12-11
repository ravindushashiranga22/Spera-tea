import { ADMIN_CORE_PERMISSIONS, type PermissionCode, effectivePermissions, permissionTitle } from '@spera-tea/shared';
import mongoose from 'mongoose';
import { forbidden, lastAdmin } from '../lib/errors.js';
import { Counter, Role, User } from '../models/index.js';

/**
 * Privilege-escalation guards (docs/rbac.md#privilege-escalation-rules).
 */

/** Grant ceiling: an actor can only grant (or take away) permissions they hold themselves. */
export function assertCanGrant(actor: ReadonlySet<PermissionCode>, codes: Iterable<string>): void {
  const missing = [...codes].filter((c) => !actor.has(c as PermissionCode));
  if (missing.length > 0) {
    throw forbidden(`You can only grant or remove permissions you hold yourself (missing: ${missing.map(permissionTitle).join(', ')}).`);
  }
}

/** Target dominance: an actor cannot manage a user or role that holds permissions the actor lacks. */
export function assertDominates(actor: ReadonlySet<PermissionCode>, target: Iterable<string>, what: string): void {
  if ([...target].some((c) => !actor.has(c as PermissionCode))) {
    throw forbidden(`You cannot manage ${what} that has permissions you do not have.`);
  }
}

/** Active users whose active roles together grant every ADMIN_CORE permission. */
export async function countActiveAdmins(): Promise<number> {
  const roles = await Role.find({ isActive: true, permissionCodes: { $in: [...ADMIN_CORE_PERMISSIONS] } })
    .select('isActive permissionCodes')
    .lean();
  if (roles.length === 0) return 0;
  const roleById = new Map(roles.map((r) => [String(r._id), r]));
  const users = await User.find({ status: 'ACTIVE', roleIds: { $in: roles.map((r) => r._id) } })
    .select('roleIds')
    .lean();
  let count = 0;
  for (const u of users) {
    const perms = effectivePermissions(u.roleIds.map((id) => roleById.get(String(id))).filter((r) => r !== undefined));
    if (ADMIN_CORE_PERMISSIONS.every((c) => perms.has(c))) count++;
  }
  return count;
}

const GUARD_ID = 'rbac-guard';

/**
 * Runs an RBAC-changing write in a transaction and refuses it if no active administrator would remain.
 *
 * Every guarded transaction also increments one shared counter document. Two concurrent transactions
 * (e.g. two admins deactivating each other) therefore write-conflict; MongoDB aborts one, the driver
 * retries it, and the retry sees the other's committed change. Without this, snapshot isolation would
 * let both commit (write skew) and leave zero administrators.
 */
export async function withAdminGuard<T>(fn: () => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(async () => {
    await Counter.updateOne({ _id: GUARD_ID }, { $inc: { seq: 1 } }, { upsert: true });
    const result = await fn();
    if ((await countActiveAdmins()) === 0) throw lastAdmin();
    return result;
  });
}

/** Runs writes atomically without the admin guard. */
export function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn);
}
