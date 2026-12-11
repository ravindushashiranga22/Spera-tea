import type { Language, PermissionCode } from '@spera-tea/shared';
import { effectivePermissions } from '@spera-tea/shared';
import type { Types } from 'mongoose';
import { Role, User } from '../models/index.js';

export interface AuthUser {
  _id: Types.ObjectId;
  employeeId: string;
  fullName: string;
  email: string;
  status: string;
  mustChangePassword: boolean;
  preferredLanguage?: Language | null;
  departmentId: Types.ObjectId;
  roleIds: Types.ObjectId[];
}

export interface AuthRole {
  _id: Types.ObjectId;
  name: string;
  isActive: boolean;
  permissionCodes: string[];
}

export interface AuthContext {
  user: AuthUser;
  roles: AuthRole[];
  permissions: Set<PermissionCode>;
  tokenHash: string;
}

/**
 * Builds the caller's identity and permissions from the database on every request. Nothing here is
 * taken from the client: roles and permissions submitted in requests are never trusted.
 */
export async function loadAuthContext(userId: Types.ObjectId, tokenHash: string): Promise<AuthContext | null> {
  const user = await User.findById(userId)
    .select('employeeId fullName email status mustChangePassword preferredLanguage departmentId roleIds')
    .lean<AuthUser>();
  if (!user || user.status !== 'ACTIVE') return null;
  const roles = await Role.find({ _id: { $in: user.roleIds } })
    .select('name isActive permissionCodes')
    .lean<AuthRole[]>();
  return { user, roles, permissions: effectivePermissions(roles), tokenHash };
}

/** Effective permissions of any user (for target-dominance checks). Inactive users hold none. */
export async function permissionsOfUser(userId: Types.ObjectId | string): Promise<Set<PermissionCode>> {
  const user = await User.findById(userId).select('status roleIds').lean();
  if (!user || user.status !== 'ACTIVE') return new Set();
  const roles = await Role.find({ _id: { $in: user.roleIds } }).select('isActive permissionCodes').lean();
  return effectivePermissions(roles);
}
