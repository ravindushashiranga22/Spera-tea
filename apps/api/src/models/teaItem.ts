import { LIMITS } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { CASE_INSENSITIVE, imageUrlPattern, jsonOptions, localizedExtras } from './common.js';

const teaItemSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.teaItemNameMax },
    nameI18n: { type: localizedExtras(LIMITS.teaItemNameMax), default: undefined },
    description: { type: String, trim: true, maxlength: LIMITS.descriptionMax },
    descriptionI18n: { type: localizedExtras(LIMITS.descriptionMax), default: undefined },
    imageUrl: { type: String, trim: true, maxlength: LIMITS.imageUrlMax, match: imageUrlPattern },
    /** Shown on the menu at all. */
    isActive: { type: Boolean, default: true },
    /** Temporarily out of stock while still listed. */
    isAvailable: { type: Boolean, default: true },
    maxQuantityPerRequest: {
      type: Number,
      default: 5,
      min: 1,
      max: LIMITS.quantityPerItemMax,
      validate: { validator: Number.isInteger, message: 'Must be an integer' },
    },
    sortOrder: { type: Number, default: 0, min: 0, max: 10_000 },
  },
  { collection: 'teaItems', timestamps: true, toJSON: jsonOptions() },
);
teaItemSchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });
teaItemSchema.index({ isActive: 1, isAvailable: 1, sortOrder: 1 });

export type TeaItemDoc = InferSchemaType<typeof teaItemSchema>;
export const TeaItem = model('TeaItem', teaItemSchema);
