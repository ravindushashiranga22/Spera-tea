import { z } from 'zod';
import { objectIdSchema, paginationQuerySchema } from './common.js';

export const auditLogListQuerySchema = paginationQuerySchema
  .extend({
    action: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/, 'Unknown action').optional(),
    actorId: objectIdSchema.optional(),
    targetType: z.string().regex(/^[a-zA-Z]{1,40}$/).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((v) => !(v.from && v.to) || new Date(v.from) <= new Date(v.to), {
    path: ['to'],
    message: '`to` must not be before `from`',
  });

export interface AuditLogDto {
  id: string;
  action: string;
  actor: { id: string; fullName: string } | null;
  targetType?: string;
  targetId?: string;
  changes?: Record<string, unknown>;
  ip?: string;
  createdAt: string;
}
