import { Schema, model, type InferSchemaType } from 'mongoose';

/** Server-side session (ADR-003). Only the SHA-256 of the cookie value is stored. */
const sessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /** Sliding idle expiry, never later than absoluteExpiresAt. TTL index deletes the document. */
    expiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 300 },
  },
  { collection: 'sessions', timestamps: true },
);
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SessionDoc = InferSchemaType<typeof sessionSchema>;
export const Session = model('Session', sessionSchema);
