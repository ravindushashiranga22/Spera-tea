import type { LocalizedExtras } from '@spera-tea/shared';
import type { Types } from 'mongoose';
import { Department, Role } from '../models/index.js';

type Id = Types.ObjectId;

export interface EmployeeDto {
  id: string;
  employeeId: string;
  fullName: string;
  email: string;
  status: string;
  department: { id: string; name: string; nameI18n?: LocalizedExtras | undefined } | null;
  roles: { id: string; name: string; isActive: boolean }[];
  phone?: string | undefined;
  jobTitle?: string | undefined;
  mustChangePassword: boolean;
  lastLoginAt?: Date | undefined;
  createdAt: Date;
  updatedAt: Date;
}

interface UserLike {
  _id: Id;
  employeeId: string;
  fullName: string;
  email: string;
  status: string;
  departmentId?: Id | null | undefined;
  roleIds: Id[];
  phone?: string | null | undefined;
  jobTitle?: string | null | undefined;
  mustChangePassword: boolean;
  lastLoginAt?: Date | null | undefined;
  createdAt: Date;
  updatedAt: Date;
}

/** Maps users to DTOs with two batched look-ups (no per-row populate). Never includes the password hash. */
export async function toEmployeeDtos(users: readonly UserLike[]): Promise<EmployeeDto[]> {
  const deptIds = [...new Set(users.flatMap((u) => (u.departmentId ? [String(u.departmentId)] : [])))];
  const roleIds = [...new Set(users.flatMap((u) => u.roleIds.map(String)))];
  const [depts, roles] = await Promise.all([
    Department.find({ _id: { $in: deptIds } }).select('name nameI18n').lean(),
    Role.find({ _id: { $in: roleIds } }).select('name isActive').lean(),
  ]);
  const deptById = new Map(depts.map((d) => [String(d._id), d]));
  const roleById = new Map(roles.map((r) => [String(r._id), r]));
  return users.map((u) => {
    const d = u.departmentId ? deptById.get(String(u.departmentId)) : undefined;
    return {
      id: String(u._id),
      employeeId: u.employeeId,
      fullName: u.fullName,
      email: u.email,
      status: u.status,
      department: d ? { id: String(d._id), name: d.name, nameI18n: extrasDto(d.nameI18n) } : null,
      roles: u.roleIds
        .map((id) => roleById.get(String(id)))
        .filter((r) => r !== undefined)
        .map((r) => ({ id: String(r._id), name: r.name, isActive: r.isActive })),
      phone: u.phone ?? undefined,
      jobTitle: u.jobTitle ?? undefined,
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt ?? undefined,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    };
  });
}

export async function toEmployeeDto(user: UserLike): Promise<EmployeeDto> {
  const [dto] = await toEmployeeDtos([user]);
  return dto!;
}

export interface RoleLike {
  _id: Id;
  name: string;
  description?: string | null | undefined;
  permissionCodes: string[];
  isActive: boolean;
  isSystem: boolean;
  selfRegistration?: boolean | null | undefined;
  createdAt: Date;
  updatedAt: Date;
}

export const toRoleDto = (r: RoleLike, userCount?: number) => ({
  id: String(r._id),
  name: r.name,
  description: r.description ?? undefined,
  permissionCodes: [...r.permissionCodes].sort(),
  isActive: r.isActive,
  isSystem: r.isSystem,
  selfRegistration: r.selfRegistration === true,
  ...(userCount !== undefined ? { userCount } : {}),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

/** Sinhala/Tamil extras as sent to clients: blank entries left out, nothing at all when none is filled. */
export function extrasDto(e: { si?: string | null | undefined; ta?: string | null | undefined } | null | undefined): LocalizedExtras | undefined {
  const out: LocalizedExtras = {};
  if (e?.si?.trim()) out.si = e.si;
  if (e?.ta?.trim()) out.ta = e.ta;
  return out.si || out.ta ? out : undefined;
}

export const toDepartmentDto = (d: {
  _id: Id;
  name: string;
  nameI18n?: { si?: string | null | undefined; ta?: string | null | undefined } | null | undefined;
  description?: string | null | undefined;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) => ({
  id: String(d._id),
  name: d.name,
  nameI18n: extrasDto(d.nameI18n),
  description: d.description ?? undefined,
  isActive: d.isActive,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});
