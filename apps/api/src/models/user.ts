import { LANGUAGES, LIMITS, USER_STATUSES } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { emailPattern, hasNoDuplicates, jsonOptions } from './common.js';

const userSchema = new Schema(
  {
    employeeId: {
      type: String,
      required: true,
      trim: true,
      maxlength: LIMITS.employeeIdMax,
      match: /^[A-Za-z0-9._-]+$/,
    },
    fullName: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.fullNameMax },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: LIMITS.emailMax,
      match: emailPattern,
    },
    /** Argon2id hash. Never selected by default and never serialized. */
    passwordHash: { type: String, required: true, select: false },
    /** Optional only while PENDING (self-registered): the administrator sets it when approving. */
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
      required: function (this: { status?: string }) {
        return this.status !== 'PENDING';
      },
    },
    roleIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Role' }],
      default: [],
      validate: [
        { validator: (v: unknown[]) => v.length <= LIMITS.rolesPerUserMax, message: 'Too many roles' },
        { validator: hasNoDuplicates, message: 'Duplicate role' },
      ],
    },
    status: { type: String, enum: USER_STATUSES, default: 'ACTIVE' },
    mustChangePassword: { type: Boolean, default: true },
    /** UI and notification language; follows the user across devices. */
    preferredLanguage: { type: String, enum: LANGUAGES, default: 'en' },
    /** The person switched off "your usual drink" suggestions (docs/habit-nudges.md). Missing = not opted out. */
    habitNudgesOptOut: { type: Boolean, default: false },
    phone: { type: String, trim: true, maxlength: LIMITS.phoneMax },
    jobTitle: { type: String, trim: true, maxlength: LIMITS.jobTitleMax },
    lastLoginAt: { type: Date },
    /** SHA-256 of the private key a self-registered person's browser uses to follow their approval. */
    registrationTokenHash: { type: String, select: false },
    /** Bumped on role / status / password change; invalidates caches and live sockets. */
    authVersion: { type: Number, default: 0, min: 0 },
  },
  { collection: 'users', timestamps: true, toJSON: jsonOptions(['passwordHash']) },
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ employeeId: 1 }, { unique: true });
userSchema.index({ registrationTokenHash: 1 }, { unique: true, sparse: true });
userSchema.index({ departmentId: 1 });
userSchema.index({ roleIds: 1 });
userSchema.index({ status: 1, fullName: 1 });

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);
