import { z } from 'zod';
import { paginationQuerySchema, queryBoolean } from './common.js';

/**
 * ACCOUNT_REGISTERED: someone signed up and waits for approval (sent to employee managers).
 * HABIT_NUDGE: the person's usual drink has not been ordered today (docs/habit-nudges.md).
 * REQUEST_DUE: a timed order is due within 15 minutes; sent to the tea shop (docs/scheduled-orders.md).
 */
export const NOTIFICATION_TYPES = ['REQUEST_CREATED', 'REQUEST_STATUS_CHANGED', 'ACCOUNT_REGISTERED', 'HABIT_NUDGE', 'REQUEST_DUE'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const notificationListQuerySchema = paginationQuerySchema.extend({
  unreadOnly: queryBoolean.optional(),
});
