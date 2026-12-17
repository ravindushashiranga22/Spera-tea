import { LIMITS, MENU_IMAGE_PATH, type MenuImageType, menuImagePath } from '@spera-tea/shared';
import { Types } from 'mongoose';
import { AppError, notFound } from '../lib/errors.js';
import { MenuImage, TeaItem } from '../models/index.js';
import type { AuthContext } from './authContext.js';

/**
 * Menu pictures uploaded by administrators (docs/menu-images.md). The type is read from the file's own first
 * bytes, never from its name or the Content-Type the browser claims, and the original file name is never kept.
 */
export function sniffImageType(data: Buffer): MenuImageType | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const badImage = (message: string) => new AppError(400, 'VALIDATION_ERROR', message, [{ path: 'image', message }]);

export async function saveMenuImage(actor: AuthContext, body: unknown) {
  if (!Buffer.isBuffer(body) || body.length === 0) throw badImage('Send a PNG, JPEG or WebP picture.');
  if (body.length > LIMITS.menuImageBytesMax) throw badImage('The picture is too large.');
  const contentType = sniffImageType(body);
  if (!contentType) throw badImage('Send a PNG, JPEG or WebP picture.');
  const doc = await MenuImage.create({ data: body, contentType, size: body.length, createdBy: actor.user._id });
  return { imageUrl: menuImagePath(String(doc._id)), contentType, size: body.length };
}

export async function getMenuImage(id: string) {
  const doc = await MenuImage.findById(id).select('data contentType').lean<{ data: Buffer | { buffer: ArrayBuffer }; contentType: string }>();
  if (!doc) throw notFound('Picture');
  const data = Buffer.isBuffer(doc.data) ? doc.data : Buffer.from((doc.data as { buffer: ArrayBuffer }).buffer);
  return { data, contentType: doc.contentType };
}

/** Deletes an uploaded picture once no menu item uses it any more. Pictures in /images/menu are left alone. */
export async function deleteMenuImageIfUnused(imageUrl: string | null | undefined): Promise<void> {
  const id = imageUrl ? MENU_IMAGE_PATH.exec(imageUrl)?.[1] : undefined;
  if (!id) return;
  if (await TeaItem.exists({ imageUrl })) return;
  await MenuImage.deleteOne({ _id: new Types.ObjectId(id) });
}
