import { z } from 'zod';
import { LIMITS } from '../limits.js';
import {
  emailSchema,
  objectIdSchema,
  optionalText,
  paginationQuerySchema,
  requiredText,
  searchQuery,
} from './common.js';

/** PENDING: registered themselves and waiting for an administrator to approve (ACTIVE) or reject (INACTIVE). */
export const USER_STATUSES = ['ACTIVE', 'INACTIVE', 'PENDING'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

const uniqueIds = z
  .array(objectIdSchema)
  .max(LIMITS.rolesPerUserMax)
  .refine((ids) => new Set(ids.map((i) => i.toLowerCase())).size === ids.length, 'Duplicate role');

const employeeFields = {
  employeeId: requiredText(LIMITS.employeeIdMax).regex(/^[A-Za-z0-9._-]+$/, 'Letters, digits, . _ - only'),
  fullName: requiredText(LIMITS.fullNameMax),
  email: emailSchema,
  departmentId: objectIdSchema,
  phone: optionalText(LIMITS.phoneMax),
  jobTitle: optionalText(LIMITS.jobTitleMax),
};

export const createEmployeeSchema = z.strictObject({
  ...employeeFields,
  /** Optional: the server assigns one (EMP-xxxxxxxx) when it is left out. */
  employeeId: employeeFields.employeeId.optional(),
  roleIds: uniqueIds.default([]),
});
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeSchema = z
  .strictObject(employeeFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

/** An administrator can approve, activate or deactivate – never put an account back into PENDING. */
export const employeeStatusSchema = z.strictObject({ status: z.enum(['ACTIVE', 'INACTIVE']) });

export const assignRolesSchema = z.strictObject({ roleIds: uniqueIds });

export const employeeListQuerySchema = paginationQuerySchema.extend({
  search: searchQuery,
  departmentId: objectIdSchema.optional(),
  roleId: objectIdSchema.optional(),
  status: z.enum(USER_STATUSES).optional(),
  sort: z.enum(['fullName', '-fullName', 'createdAt', '-createdAt', 'lastLoginAt', '-lastLoginAt']).default('fullName'),
});
