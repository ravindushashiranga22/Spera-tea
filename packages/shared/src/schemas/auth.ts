import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { PERMISSION_CODES, type PermissionCode } from '../permissions.js';
import { emailSchema, objectIdSchema, requiredText } from './common.js';

export const loginSchema = z.strictObject({
  email: emailSchema,
  // Login accepts any non-empty password up to the max; strength rules apply when passwords are set.
  password: z.string().min(1, 'Required').max(LIMITS.passwordMax),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const newPasswordSchema = z
  .string()
  .min(LIMITS.passwordMin, `Use at least ${LIMITS.passwordMin} characters`)
  .max(LIMITS.passwordMax);

/** Email names shorter than this are not checked: one or two letters would rule out almost every password. */
export const EMAIL_NAME_MIN = 3;

/**
 * The part of the email before the @ if the password contains it (any case), else null. A name is the first
 * thing a guesser tries, so a new password must not contain it. Used by the API (the real check) and the
 * change-password page (to say which word to avoid before sending).
 */
export function emailNameInPassword(email: string, password: string): string | null {
  const name = (email.split('@')[0] ?? '').toLowerCase();
  if (name.length < EMAIL_NAME_MIN) return null;
  return password.toLowerCase().includes(name) ? name : null;
}

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1, 'Required').max(LIMITS.passwordMax),
    newPassword: newPasswordSchema,
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'New password must differ from the current one',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const meSchema = z.object({
  id: z.string(),
  employeeId: z.string(),
  fullName: z.string(),
  email: z.string(),
  mustChangePassword: z.boolean(),
  department: z.object({ id: z.string(), name: z.string() }).nullable(),
  roles: z.array(z.object({ id: z.string(), name: z.string() })),
  permissions: z.array(z.enum(PERMISSION_CODES as [PermissionCode, ...PermissionCode[]])),
  preferredLanguage: z.enum(['en', 'si', 'ta']),
});
export type Me = z.infer<typeof meSchema>;

/**
 * Self-registration. The account is created as PENDING and cannot sign in until an administrator approves it.
 * Only roles an administrator has opened for sign-up are accepted. No employee ID (the server assigns SU-…)
 * and no department: the administrator sets the department when approving.
 */
export const registerSchema = z.strictObject({
  fullName: requiredText(LIMITS.fullNameMax),
  email: emailSchema,
  roleId: objectIdSchema,
  password: newPasswordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

/** Sign-up answer: a private key the "Request sent" page uses to follow its own account's status. */
export interface RegisterResult {
  status: 'PENDING';
  statusToken: string;
}

/** The status key from sign-up (32 random bytes, base64url). Sent in the body, never in a URL. */
export const registrationStatusSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid key') });

/** What a status key can learn: only that account's state. */
export interface RegistrationStatus {
  status: 'PENDING' | 'ACTIVE' | 'INACTIVE';
}

/** What the public sign-up form may offer. */
export interface RegistrationOptions {
  roles: { id: string; name: string; description?: string | undefined }[];
}
