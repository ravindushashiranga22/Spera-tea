import { type CreateTeaItemInput, type LocalizedExtras, MENU_IMAGE_PATH } from '@spera-tea/shared';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import { AppError, notFound } from '../lib/errors.js';
import { CASE_INSENSITIVE, MenuImage, TeaItem } from '../models/index.js';
import { audit, diff } from './audit.js';
import type { AuthContext } from './authContext.js';
import { extrasDto } from './dto.js';
import { deleteMenuImageIfUnused } from './menuImages.js';
import { inTransaction } from './rbac.js';
import { type Translator, translateBoth } from './translate.js';

interface TeaItemLike {
  _id: Types.ObjectId;
  name: string;
  nameI18n?: { si?: string | null | undefined; ta?: string | null | undefined } | null | undefined;
  description?: string | null | undefined;
  descriptionI18n?: { si?: string | null | undefined; ta?: string | null | undefined } | null | undefined;
  imageUrl?: string | null | undefined;
  isActive: boolean;
  isAvailable: boolean;
  maxQuantityPerRequest: number;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export const toTeaItemDto = (t: TeaItemLike) => ({
  id: String(t._id),
  name: t.name,
  nameI18n: extrasDto(t.nameI18n),
  description: t.description ?? undefined,
  descriptionI18n: extrasDto(t.descriptionI18n),
  imageUrl: t.imageUrl ?? undefined,
  isActive: t.isActive,
  isAvailable: t.isAvailable,
  maxQuantityPerRequest: t.maxQuantityPerRequest,
  sortOrder: t.sortOrder,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

/**
 * The menu. Without `includeInactive` it lists active items only; temporarily unavailable items stay
 * listed (shown as "unavailable") so employees know they exist.
 */
export async function listTeaItems(includeInactive: boolean) {
  const docs = await TeaItem.find(includeInactive ? {} : { isActive: true })
    .collation(CASE_INSENSITIVE)
    .sort({ sortOrder: 1, name: 1, _id: 1 })
    .lean<TeaItemLike[]>();
  return docs.map(toTeaItemDto);
}

type TeaItemInput = Partial<Omit<CreateTeaItemInput, 'imageUrl'>> & { imageUrl?: string | null };
type Extras = { si?: string | null | undefined; ta?: string | null | undefined } | null | undefined;

/** An uploaded picture must exist; other paths (/images/menu/...) and URLs are taken as they are. */
async function assertImageExists(imageUrl: string | null | undefined) {
  const id = imageUrl ? MENU_IMAGE_PATH.exec(imageUrl)?.[1] : undefined;
  if (id && !(await MenuImage.exists({ _id: id }))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'That picture was not found. Upload it again.', [{ path: 'imageUrl', message: 'Picture not found' }]);
  }
}

/**
 * Sinhala and Tamil for one field (docs/menu-images.md#automatic-translation). Typed-in translations win;
 * a blank one is filled automatically. With none typed in, translations follow the English: kept while it
 * is unchanged (and present), made again when it changes.
 */
async function translationsFor(
  translator: Translator,
  english: string | undefined,
  given: Extras,
  previous: Extras,
  englishChanged: boolean,
): Promise<LocalizedExtras | undefined> {
  if (!english?.trim()) return undefined;
  const keep = given ?? (englishChanged ? undefined : previous ?? undefined);
  const si = keep?.si?.trim() || undefined;
  const ta = keep?.ta?.trim() || undefined;
  if (si && ta) return { si, ta };
  const auto = await translateBoth(translator, english);
  const out = { ...((si ?? auto.si) ? { si: si ?? auto.si } : {}), ...((ta ?? auto.ta) ? { ta: ta ?? auto.ta } : {}) };
  return Object.keys(out).length ? out : undefined;
}

export async function createTeaItem(actor: AuthContext, input: CreateTeaItemInput, req: Request, translator: Translator) {
  await assertImageExists(input.imageUrl);
  // Translated before the transaction: an outside call must not hold it open.
  const nameI18n = await translationsFor(translator, input.name, input.nameI18n, undefined, true);
  const descriptionI18n = await translationsFor(translator, input.description, input.descriptionI18n, undefined, true);
  const data = { ...input, nameI18n, descriptionI18n };
  return inTransaction(async () => {
    const [doc] = await TeaItem.create([data]);
    await audit(req, {
      actorId: actor.user._id,
      action: 'TEA_ITEM_CREATED',
      targetType: 'teaItem',
      targetId: String(doc!._id),
      changes: { ...data },
    });
    return toTeaItemDto(doc!.toObject() as TeaItemLike);
  });
}

export async function updateTeaItem(actor: AuthContext, id: string, input: TeaItemInput, req: Request, translator: Translator) {
  const current = await TeaItem.findById(id).lean<TeaItemLike>();
  if (!current) throw notFound('Tea item');
  await assertImageExists(input.imageUrl);

  const set: Record<string, unknown> = {};
  const unset: Record<string, ''> = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === 'nameI18n' || k === 'descriptionI18n' || k === 'imageUrl') continue;
    set[k] = v;
  }
  if (input.imageUrl === null) unset.imageUrl = '';
  else if (input.imageUrl !== undefined) set.imageUrl = input.imageUrl;

  // Translations: only worked out when the English or the translations themselves are part of this change.
  const name = input.name ?? current.name;
  if (input.name !== undefined || input.nameI18n !== undefined) {
    set.nameI18n = await translationsFor(translator, name, input.nameI18n, current.nameI18n, input.name !== undefined && input.name !== current.name);
  }
  const description = input.description !== undefined ? input.description : (current.description ?? undefined);
  if (input.description !== undefined || input.descriptionI18n !== undefined) {
    const value = await translationsFor(
      translator,
      description,
      input.descriptionI18n,
      current.descriptionI18n,
      input.description !== undefined && input.description !== (current.description ?? undefined),
    );
    if (value) set.descriptionI18n = value;
    else unset.descriptionI18n = '';
  }
  for (const k of ['nameI18n', 'descriptionI18n'] as const) if (k in set && set[k] === undefined) {
    delete set[k];
    unset[k] = '';
  }

  const after = await inTransaction(async () => {
    const before = await TeaItem.findById(id).lean<TeaItemLike>();
    if (!before) throw notFound('Tea item');
    const doc = await TeaItem.findByIdAndUpdate(
      id,
      { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { returnDocument: 'after', runValidators: true },
    ).lean<TeaItemLike>();
    await audit(req, {
      actorId: actor.user._id,
      action: 'TEA_ITEM_UPDATED',
      targetType: 'teaItem',
      targetId: id,
      changes: diff({ ...before }, { ...set, ...Object.fromEntries(Object.keys(unset).map((k) => [k, null])) }),
    });
    return doc!;
  });
  // A replaced or removed upload is deleted once nothing uses it.
  if (current.imageUrl && current.imageUrl !== after.imageUrl) await deleteMenuImageIfUnused(current.imageUrl);
  return toTeaItemDto(after);
}
