import { NOTIFICATION_TYPES, REQUEST_STATUSES } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { jsonOptions } from './common.js';

export const NOTIFICATION_RETENTION_SECONDS = 90 * 24 * 60 * 60;

const notificationSchema = new Schema(
  {
    recipientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    requestId: { type: Schema.Types.ObjectId, ref: 'TeaRequest' },
    /** For REQUEST_STATUS_CHANGED: the status the request moved to. */
    status: { type: String, enum: REQUEST_STATUSES },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, trim: true, maxlength: 300 },
    readAt: { type: Date, default: null },
  },
  { collection: 'notifications', timestamps: true, toJSON: jsonOptions() },
);
notificationSchema.index({ recipientId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: NOTIFICATION_RETENTION_SECONDS });

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;
export const Notification = model('Notification', notificationSchema);
