import type { CreateTeaItemInput } from '@spera-tea/shared';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import { notFound } from '../lib/errors.js';
import { CASE_INSENSITIVE, TeaItem } from '../models/index.js';
import { audit, diff } from './audit.js';
import type { AuthContext } from './authContext.js';
import { extrasDto } from './dto.js';
import { inTransaction } from './rbac.js';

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

export async function createTeaItem(actor: AuthContext, input: CreateTeaItemInput, req: Request) {
  return inTransaction(async () => {
    const [doc] = await TeaItem.create([input]);
    await audit(req, {
      actorId: actor.user._id,
      action: 'TEA_ITEM_CREATED',
      targetType: 'teaItem',
      targetId: String(doc!._id),
      changes: { ...input },
    });
    return toTeaItemDto(doc!.toObject() as TeaItemLike);
  });
}

export async function updateTeaItem(actor: AuthContext, id: string, input: Partial<CreateTeaItemInput>, req: Request) {
  return inTransaction(async () => {
    const before = await TeaItem.findById(id).lean<TeaItemLike>();
    if (!before) throw notFound('Tea item');
    const after = await TeaItem.findByIdAndUpdate(id, { $set: input }, { returnDocument: 'after', runValidators: true }).lean<TeaItemLike>();
    await audit(req, {
      actorId: actor.user._id,
      action: 'TEA_ITEM_UPDATED',
      targetType: 'teaItem',
      targetId: id,
      changes: diff({ ...before }, { ...input }),
    });
    return toTeaItemDto(after!);
  });
}
