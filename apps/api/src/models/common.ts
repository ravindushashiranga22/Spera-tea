import { Schema, type SchemaOptions } from 'mongoose';

/** Case-insensitive collation used for unique human-entered names (roles, departments, tea items). */
export const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;

/**
 * JSON shape for API responses: `_id` → `id`, no `__v`, and never any field listed in `hidden`.
 */
/** Optional Sinhala / Tamil versions of an admin-entered text (the base field is English / default). */
export function localizedExtras(max: number) {
  return new Schema(
    { si: { type: String, trim: true, maxlength: max }, ta: { type: String, trim: true, maxlength: max } },
    { _id: false },
  );
}

export function jsonOptions(hidden: readonly string[] = []): SchemaOptions['toJSON'] {
  return {
    versionKey: false,
    virtuals: false,
    transform(_doc, ret: Record<string, unknown>) {
      ret.id = String(ret._id);
      delete ret._id;
      for (const key of hidden) delete ret[key];
      return ret;
    },
  };
}

export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const imageUrlPattern = /^(https?:\/\/|\/(?!\/))[^\s]*$/i;

export function hasNoDuplicates(values: readonly unknown[]): boolean {
  const keys = values.map((v) => String(v).toLowerCase());
  return new Set(keys).size === keys.length;
}
