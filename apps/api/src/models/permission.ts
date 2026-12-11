import { PERMISSION_GROUPS } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { LIMITS } from '@spera-tea/shared';
import { jsonOptions } from './common.js';

const permissionSchema = new Schema(
  {
    code: { type: String, required: true, match: /^[A-Z][A-Z0-9_]{2,63}$/ },
    group: { type: String, required: true, enum: PERMISSION_GROUPS },
    description: { type: String, required: true, trim: true, maxlength: LIMITS.descriptionMax },
  },
  { collection: 'permissions', timestamps: true, toJSON: jsonOptions() },
);
permissionSchema.index({ code: 1 }, { unique: true });

export type PermissionDoc = InferSchemaType<typeof permissionSchema>;
export const Permission = model('Permission', permissionSchema);
