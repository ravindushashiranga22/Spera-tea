import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { optionalText, requiredText } from './common.js';
import { localizedExtrasSchema } from '../i18n.js';

export const createDepartmentSchema = z.strictObject({
  name: requiredText(LIMITS.departmentNameMax),
  nameI18n: localizedExtrasSchema(LIMITS.departmentNameMax).optional(),
  description: optionalText(LIMITS.descriptionMax),
});

export const updateDepartmentSchema = createDepartmentSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const departmentStatusSchema = z.strictObject({ isActive: z.boolean() });

export const departmentListQuerySchema = z.strictObject({
  includeInactive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
