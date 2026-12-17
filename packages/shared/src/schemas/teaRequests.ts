import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { REQUEST_STATUSES } from '../status.js';
import { objectIdSchema, optionalText, paginationQuerySchema, queryList, searchQuery } from './common.js';

export const requestStatusSchema = z.enum(REQUEST_STATUSES);

export const createTeaRequestSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        teaItemId: objectIdSchema,
        // Upper bound here is the global max; the per-item max is checked by the service.
        quantity: z.number().int().min(1).max(LIMITS.quantityPerItemMax),
      }),
    )
    .min(1, 'Choose at least one item')
    .max(LIMITS.requestItemsMax)
    .refine(
      (items) => new Set(items.map((i) => i.teaItemId.toLowerCase())).size === items.length,
      'Each item may appear only once; change its quantity instead',
    ),
  instructions: optionalText(LIMITS.instructionsMax),
  /**
   * Preferred delivery time (ISO 8601). Left out = as soon as possible. The server checks it is later today
   * in the office's time zone and inside office hours (see `scheduleProblem`).
   */
  scheduledFor: z.iso.datetime({ offset: true }).optional(),
});
export type CreateTeaRequestInput = z.infer<typeof createTeaRequestSchema>;

/**
 * Tea-maker status change. `expectedStatus` is the status the client saw; if it no longer matches the
 * server returns 409 STALE_STATE instead of applying the change to a request someone else moved.
 * Cancellation has its own endpoint, so CANCELLED is not accepted here.
 */
export const updateTeaRequestStatusSchema = z
  .strictObject({
    status: z.enum(['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'REJECTED']),
    expectedStatus: requestStatusSchema,
    reason: optionalText(LIMITS.reasonMax),
  })
  .refine((v) => v.status !== 'REJECTED' || (v.reason !== undefined && v.reason.length > 0), {
    path: ['reason'],
    message: 'A reason is required when rejecting',
  });
export type UpdateTeaRequestStatusInput = z.infer<typeof updateTeaRequestStatusSchema>;

/**
 * Tea shop has the order in front of them. `open: true` means a tea maker opened the order itself (from the
 * phone notification or by tapping it); a waiting order is then accepted for them, which the requester sees
 * as "Done". Without it (the card merely shown on the board) only the Seen receipt is recorded.
 */
export const markTeaRequestSeenSchema = z.strictObject({ open: z.boolean().optional() });
export type MarkTeaRequestSeenInput = z.infer<typeof markTeaRequestSeenSchema>;

export const cancelTeaRequestSchema = z.strictObject({ reason: optionalText(LIMITS.reasonMax) });

export const teaRequestListQuerySchema = paginationQuerySchema
  .extend({
    scope: z.enum(['mine', 'all']).default('mine'),
    status: queryList(requestStatusSchema).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    departmentId: objectIdSchema.optional(),
    requestedBy: objectIdSchema.optional(),
    search: searchQuery,
    sort: z.enum(['createdAt', '-createdAt', 'requestNo', '-requestNo']).default('-createdAt'),
  })
  .refine((v) => !(v.from && v.to) || new Date(v.from) <= new Date(v.to), {
    path: ['to'],
    message: '`to` must not be before `from`',
  });
