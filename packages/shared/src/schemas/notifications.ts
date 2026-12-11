import { z } from 'zod';
import { paginationQuerySchema, queryBoolean } from './common.js';

/** ACCOUNT_REGISTERED: someone signed up and waits for approval (sent to employee managers). */
export const NOTIFICATION_TYPES = ['REQUEST_CREATED', 'REQUEST_STATUS_CHANGED', 'ACCOUNT_REGISTERED'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const notificationListQuerySchema = paginationQuerySchema.extend({
  unreadOnly: queryBoolean.optional(),
});
