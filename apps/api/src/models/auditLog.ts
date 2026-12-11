import { Schema, model, type InferSchemaType } from 'mongoose';
import { jsonOptions } from './common.js';

/** Append-only. `changes` must never contain secrets (password hashes, session tokens). */
const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, required: true, match: /^[A-Z][A-Z0-9_]{2,63}$/ },
    targetType: { type: String, maxlength: 40 },
    targetId: { type: String, maxlength: 64 },
    changes: { type: Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 300 },
  },
  {
    collection: 'auditLogs',
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: jsonOptions(),
  },
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;
export const AuditLog = model('AuditLog', auditLogSchema);
