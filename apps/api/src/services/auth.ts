import { type Language, type LoginInput, type Me, emailNameInPassword } from '@spera-tea/shared';
import type { Request } from 'express';
import { AppError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { Department, User } from '../models/index.js';
import { audit } from './audit.js';
import type { AuthContext } from './authContext.js';
import { loadAuthContext } from './authContext.js';
import type { PasswordHasher } from './passwords.js';
import { inTransaction } from './rbac.js';
import { type SessionConfig, createSession, revokeUserSessions } from './sessions.js';

const INVALID = () => new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');

export async function buildMe(auth: AuthContext): Promise<Me> {
  const dept = await Department.findById(auth.user.departmentId).select('name').lean();
  return {
    id: String(auth.user._id),
    employeeId: auth.user.employeeId,
    fullName: auth.user.fullName,
    email: auth.user.email,
    mustChangePassword: auth.user.mustChangePassword,
    department: dept ? { id: String(dept._id), name: dept.name } : null,
    roles: auth.roles.filter((r) => r.isActive).map((r) => ({ id: String(r._id), name: r.name })),
    permissions: [...auth.permissions].sort(),
    preferredLanguage: auth.user.preferredLanguage ?? 'en',
  };
}

/** Saves the user's language so it follows them to other devices and is used for their notifications. */
export async function updatePreferences(auth: AuthContext, input: { preferredLanguage: Language }): Promise<Me> {
  await User.updateOne({ _id: auth.user._id }, { $set: { preferredLanguage: input.preferredLanguage } }, { runValidators: true });
  return buildMe({ ...auth, user: { ...auth.user, preferredLanguage: input.preferredLanguage } });
}

/** Best-effort audit for authentication events: a logging failure must not break login. */
async function authAudit(req: Request, logger: Logger, entry: Parameters<typeof audit>[1]) {
  try {
    await audit(req, entry);
  } catch (err) {
    logger.error('audit write failed', { action: entry.action, error: err instanceof Error ? err.message : String(err) });
  }
}

export async function login(
  input: LoginInput,
  deps: { hasher: PasswordHasher; sessions: SessionConfig; logger: Logger },
  req: Request,
): Promise<{ token: string; expiresAt: Date; me: Me }> {
  const user = await User.findOne({ email: input.email }).select('+passwordHash status').lean();
  if (!user) {
    await deps.hasher.verifyAgainstDummy(input.password);
    await authAudit(req, deps.logger, { actorId: null, action: 'LOGIN_FAILED', changes: { email: input.email, reason: 'unknown_email' } });
    throw INVALID();
  }
  const result = await deps.hasher.verify(user.passwordHash, input.password);
  if (!result.ok) {
    await authAudit(req, deps.logger, { actorId: null, action: 'LOGIN_FAILED', targetType: 'user', targetId: String(user._id), changes: { reason: 'bad_password' } });
    throw INVALID();
  }
  // Status is revealed only after a correct password.
  if (user.status === 'PENDING') {
    await authAudit(req, deps.logger, { actorId: user._id, action: 'LOGIN_BLOCKED_PENDING', targetType: 'user', targetId: String(user._id) });
    throw new AppError(403, 'ACCOUNT_PENDING', 'Your account is waiting for an administrator to approve it.');
  }
  if (user.status !== 'ACTIVE') {
    await authAudit(req, deps.logger, { actorId: user._id, action: 'LOGIN_BLOCKED_INACTIVE', targetType: 'user', targetId: String(user._id) });
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Your account is deactivated. Contact an administrator.');
  }
  if (result.needsRehash) {
    // Pepper rotation or stronger parameters: upgrade transparently.
    await User.updateOne({ _id: user._id }, { $set: { passwordHash: await deps.hasher.hash(input.password) } });
  }
  const { token, expiresAt } = await createSession(user._id, deps.sessions, { ip: req.ip, userAgent: req.get('user-agent') });
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  await authAudit(req, deps.logger, { actorId: user._id, action: 'LOGIN_SUCCEEDED', targetType: 'user', targetId: String(user._id) });

  const auth = await loadAuthContext(user._id, '');
  if (!auth) throw INVALID();
  return { token, expiresAt, me: await buildMe(auth) };
}

export async function changePassword(
  auth: AuthContext,
  input: { currentPassword: string; newPassword: string },
  hasher: PasswordHasher,
  req: Request,
): Promise<void> {
  const user = await User.findById(auth.user._id).select('+passwordHash email').lean();
  if (!user) throw INVALID();
  const result = await hasher.verify(user.passwordHash, input.currentPassword);
  if (!result.ok) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Current password is incorrect.', [
      { path: 'currentPassword', message: 'Incorrect password' },
    ]);
  }
  const name = emailNameInPassword(user.email, input.newPassword);
  if (name) {
    // The word is the user's own email name, shown only to them; the password itself is never echoed or logged.
    throw new AppError(400, 'VALIDATION_ERROR', `Choose a password that does not contain "${name}" (from your email).`, [
      { path: 'newPassword', message: `Must not contain "${name}" (from your email)` },
    ]);
  }
  const passwordHash = await hasher.hash(input.newPassword);
  await inTransaction(async () => {
    await User.updateOne(
      { _id: auth.user._id },
      { $set: { passwordHash, mustChangePassword: false }, $inc: { authVersion: 1 } },
    );
    await audit(req, { actorId: auth.user._id, action: 'PASSWORD_CHANGED', targetType: 'user', targetId: String(auth.user._id) });
  });
  // Sign out every other device; keep the current session.
  await revokeUserSessions(auth.user._id, auth.tokenHash);
}
