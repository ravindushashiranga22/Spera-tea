import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { optionalText, requiredText } from './common.js';
import { localizedExtrasSchema } from '../i18n.js';

/** Absolute http(s) URL or a site-relative path. `javascript:` and other schemes are rejected. */
export const imageUrlSchema = z
  .string()
  .trim()
  .max(LIMITS.imageUrlMax)
  .regex(/^(https?:\/\/|\/(?!\/))[^\s]*$/i, 'Must be an http(s) URL or a path starting with /');

export const createTeaItemSchema = z.strictObject({
  name: requiredText(LIMITS.teaItemNameMax),
  /** Sinhala / Tamil names; `name` is the English / default one. */
  nameI18n: localizedExtrasSchema(LIMITS.teaItemNameMax).optional(),
  description: optionalText(LIMITS.descriptionMax),
  descriptionI18n: localizedExtrasSchema(LIMITS.descriptionMax).optional(),
  imageUrl: imageUrlSchema.optional(),
  isActive: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
  maxQuantityPerRequest: z.number().int().min(1).max(LIMITS.quantityPerItemMax).default(5),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type CreateTeaItemInput = z.infer<typeof createTeaItemSchema>;

export const updateTeaItemSchema = z
  .strictObject({
    name: requiredText(LIMITS.teaItemNameMax),
    nameI18n: localizedExtrasSchema(LIMITS.teaItemNameMax),
    description: optionalText(LIMITS.descriptionMax),
    descriptionI18n: localizedExtrasSchema(LIMITS.descriptionMax),
    /** null removes the picture (the menu then shows a cup icon). */
    imageUrl: imageUrlSchema.nullable(),
    isActive: z.boolean(),
    isAvailable: z.boolean(),
    maxQuantityPerRequest: z.number().int().min(1).max(LIMITS.quantityPerItemMax),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/** Picture types an admin may upload for a menu item. */
export const MENU_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type MenuImageType = (typeof MENU_IMAGE_TYPES)[number];

/** Where an uploaded menu picture is served from (same origin, through the web app's /api proxy). */
export const menuImagePath = (id: string) => `/api/menu-images/${id}`;
export const MENU_IMAGE_PATH = /^\/api\/menu-images\/([a-f0-9]{24})$/;

export const teaItemListQuerySchema = z.strictObject({
  /** Honoured only for holders of MANAGE_TEA_MENU; everyone else sees the active menu. */
  includeInactive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
