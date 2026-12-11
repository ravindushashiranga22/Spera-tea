import { LIMITS } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { CASE_INSENSITIVE, jsonOptions, localizedExtras } from './common.js';

const departmentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.departmentNameMax },
    nameI18n: { type: localizedExtras(LIMITS.departmentNameMax), default: undefined },
    description: { type: String, trim: true, maxlength: LIMITS.descriptionMax },
    isActive: { type: Boolean, default: true },
  },
  { collection: 'departments', timestamps: true, toJSON: jsonOptions() },
);
departmentSchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });

export type DepartmentDoc = InferSchemaType<typeof departmentSchema>;
export const Department = model('Department', departmentSchema);
