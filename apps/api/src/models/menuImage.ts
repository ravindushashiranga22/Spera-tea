import { LIMITS, MENU_IMAGE_TYPES } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';

/**
 * A menu picture uploaded by an administrator (docs/menu-images.md). Kept in MongoDB because the API's host
 * has no lasting disk. The browser shrinks pictures to 512 px first, so each is small.
 */
const menuImageSchema = new Schema(
  {
    data: { type: Buffer, required: true },
    contentType: { type: String, required: true, enum: [...MENU_IMAGE_TYPES] },
    size: { type: Number, required: true, min: 1, max: LIMITS.menuImageBytesMax },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'menuImages', timestamps: { createdAt: true, updatedAt: false } },
);

export type MenuImageDoc = InferSchemaType<typeof menuImageSchema>;
export const MenuImage = model('MenuImage', menuImageSchema);
