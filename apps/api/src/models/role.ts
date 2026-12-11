import { LIMITS, isPermissionCode } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { CASE_INSENSITIVE, hasNoDuplicates, jsonOptions } from './common.js';

const roleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.roleNameMax },
    description: { type: String, trim: true, maxlength: LIMITS.descriptionMax },
    permissionCodes: {
      type: [String],
      default: [],
      validate: [
        { validator: (v: string[]) => v.every(isPermissionCode), message: 'Unknown permission code' },
        { validator: hasNoDuplicates, message: 'Duplicate permission code' },
      ],
    },
    isActive: { type: Boolean, default: true },
    /** An administrator opened this role on the public sign-up form. Sign-ups still need approval. */
    selfRegistration: { type: Boolean, default: false },
    /** Created by the seed. Display only – grants no special treatment. */
    isSystem: { type: Boolean, default: false },
  },
  { collection: 'roles', timestamps: true, toJSON: jsonOptions() },
);
roleSchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });
roleSchema.index({ permissionCodes: 1 });

export type RoleDoc = InferSchemaType<typeof roleSchema>;
export const Role = model('Role', roleSchema);
