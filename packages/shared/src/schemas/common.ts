import { z } from 'zod';
import { LIMITS } from '../limits.js';

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Must be a valid id');

/** Trimmed, non-empty string with a maximum length. */
export const requiredText = (max: number) => z.string().trim().min(1, 'Required').max(max);
/** Trimmed optional string; empty string becomes undefined. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

export const emailSchema = z.string().trim().toLowerCase().max(LIMITS.emailMax).pipe(z.email('Enter a valid email address'));

/** Query-string boolean: only the literal strings "true"/"false" are accepted. */
export const queryBoolean = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Comma-separated query list, e.g. `status=PENDING,ACCEPTED`. */
export const queryList = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .max(500)
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(item).max(20));

export const paginationQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(LIMITS.pageSizeMax).default(20),
});

export const searchQuery = z.string().trim().max(LIMITS.searchMax).optional();

export const paginatedSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  });

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_STATUS_TRANSITION',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'ACCOUNT_INACTIVE',
  'ACCOUNT_PENDING',
  'PASSWORD_CHANGE_REQUIRED',
  'NOT_FOUND',
  'CONFLICT',
  'STALE_STATE',
  'LAST_ADMIN',
  'ITEM_UNAVAILABLE',
  'OPEN_REQUEST_LIMIT',
  'DUPLICATE_REQUEST',
  'RATE_LIMITED',
  'PUSH_DISABLED',
  'NO_PUSH_DEVICE',
  'NUDGE_CLOSED',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    requestId: z.string().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
