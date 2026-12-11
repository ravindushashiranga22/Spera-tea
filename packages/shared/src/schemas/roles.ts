import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { PERMISSION_CODES, type PermissionCode } from '../permissions.js';
import { optionalText, paginationQuerySchema, requiredText, searchQuery } from './common.js';

export const permissionCodeSchema = z.enum(PERMISSION_CODES as [PermissionCode, ...PermissionCode[]]);

const permissionCodeList = z
  .array(permissionCodeSchema)
  .max(PERMISSION_CODES.length)
  .refine((codes) => new Set(codes).size === codes.length, 'Duplicate permission');

export const createRoleSchema = z.strictObject({
  name: requiredText(LIMITS.roleNameMax),
  description: optionalText(LIMITS.descriptionMax),
  permissionCodes: permissionCodeList.default([]),
  /** Listed on the public sign-up form, so people can request it for themselves. */
  selfRegistration: z.boolean().default(false),
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z
  .strictObject({
    name: requiredText(LIMITS.roleNameMax),
    description: optionalText(LIMITS.descriptionMax),
    isActive: z.boolean(),
    selfRegistration: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const setRolePermissionsSchema = z.strictObject({ permissionCodes: permissionCodeList });

export const updatePermissionSchema = z.strictObject({ description: requiredText(LIMITS.descriptionMax) });

export const roleListQuerySchema = paginationQuerySchema.extend({
  search: searchQuery,
  isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
