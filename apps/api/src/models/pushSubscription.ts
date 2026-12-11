import { Schema, model, type InferSchemaType } from 'mongoose';

/** Most devices one person can register; the oldest is dropped when a new one is added past this. */
export const MAX_PUSH_DEVICES_PER_USER = 10;

/**
 * One browser or phone that receives Web Push messages for a user. The endpoint is the push service's
 * address for that browser; p256dh and auth are the browser's keys used to encrypt each message to it.
 */
const pushSubscriptionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    endpoint: { type: String, required: true, maxlength: 1000 },
    keys: {
      p256dh: { type: String, required: true, maxlength: 200 },
      auth: { type: String, required: true, maxlength: 100 },
    },
    userAgent: { type: String, maxlength: 300 },
    lastSuccessAt: { type: Date, default: null },
  },
  { collection: 'push_subscriptions', timestamps: true },
);
pushSubscriptionSchema.index({ endpoint: 1 }, { unique: true });
pushSubscriptionSchema.index({ userId: 1, createdAt: -1 });

export type PushSubscriptionDoc = InferSchemaType<typeof pushSubscriptionSchema>;
export const PushSubscription = model('PushSubscription', pushSubscriptionSchema);
