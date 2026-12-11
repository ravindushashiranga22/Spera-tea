import type { RegisterInput, RegisterResult, RegistrationOptions, RegistrationStatus } from '@spera-tea/shared';
import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import type { Logger } from '../lib/logger.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { Role, User } from '../models/index.js';
import { audit } from './audit.js';
import type { PasswordHasher } from './passwords.js';
import { createNotifications, employeeManagerIds, publishNotifications } from './notifications.js';
import { inTransaction } from './rbac.js';
import { hashToken } from './sessions.js';

/** The active roles an administrator opened for sign-up. Names only. */
export async function registrationOptions(): Promise<RegistrationOptions> {
  const roles = await Role.find({ isActive: true, selfRegistration: true }).select('name description').sort({ name: 1 }).lean();
  return {
    roles: roles.map((r) => ({ id: String(r._id), name: r.name, description: r.description ?? undefined })),
  };
}

/**
 * Creates a PENDING account with the role the person asked for. It cannot sign in, and holds no permissions
 * (sessions are only issued to ACTIVE users), until an administrator approves it.
 */
export async function register(input: RegisterInput, deps: { hasher: PasswordHasher; logger: Logger }, req: Request): Promise<RegisterResult> {
  const role = await Role.exists({ _id: input.roleId, isActive: true, selfRegistration: true });
  // Only roles an administrator opened for sign-up – never whatever id the browser sends.
  if (!role) throw badRequest('Choose a role from the list.', [{ path: 'roleId', message: 'Role not available for sign-up' }]);

  // A clear field error (the form suggests another address); the unique index still guards races.
  if (await User.exists({ email: input.email })) {
    throw new AppError(409, 'CONFLICT', 'That email is already registered.', [{ path: 'email', message: 'This email is already registered' }]);
  }
  const employeeId = await freeEmployeeId();

  const passwordHash = await deps.hasher.hash(input.password);
  // Only the hash is stored; the key itself goes back to this browser once.
  const statusToken = randomBytes(32).toString('base64url');
  const { user, saved } = await inTransaction(async () => {
    const [created] = await User.create([
      {
        employeeId,
        fullName: input.fullName,
        email: input.email,
        roleIds: [input.roleId],
        passwordHash,
        status: 'PENDING',
        mustChangePassword: false,
        registrationTokenHash: hashToken(statusToken),
      },
    ]);
    await audit(req, {
      actorId: created!._id,
      action: 'EMPLOYEE_REGISTERED',
      targetType: 'user',
      targetId: String(created!._id),
      changes: { employeeId, email: input.email, roleIds: [input.roleId] },
    });
    const saved = await createNotifications(
      (await employeeManagerIds()).map((recipientId) => ({
        recipientId,
        type: 'ACCOUNT_REGISTERED' as const,
        message: () => ({ kind: 'ACCOUNT_REGISTERED' as const, fullName: input.fullName.slice(0, 120) }),
      })),
    );
    return { user: created!, saved };
  });
  publishNotifications(saved);
  deps.logger.info('account registered, waiting for approval', { requestId: req.requestId, userId: String(user._id) });
  return { status: 'PENDING', statusToken };
}

/**
 * The state of the one account this key belongs to. Unknown keys get the same 404 whatever the reason,
 * so the endpoint cannot be used to learn anything about other accounts.
 */
export async function registrationStatus(token: string): Promise<RegistrationStatus> {
  const user = await User.findOne({ registrationTokenHash: hashToken(token) }).select('status').lean();
  if (!user) throw notFound('Sign-up request');
  return { status: user.status };
}

/** "SU-" + 8 random characters: self-registered, until an administrator sets the real employee ID. */
async function freeEmployeeId(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const id = `SU-${randomBytes(5).toString('hex').toUpperCase().slice(0, 8)}`;
    if (!(await User.exists({ employeeId: id }))) return id;
  }
  throw new AppError(503, 'INTERNAL_ERROR', 'Could not create the account right now. Please try again.');
}
