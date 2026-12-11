/**
 * Bootstraps an administrator account (first install, or recovery when every admin is locked out).
 *
 *   npm run admin:create -w @spera-tea/api -- --email admin@company.example --name "Jane Doe" --employee-id ADM-001
 *
 * Prints a one-time temporary password; the user must change it at first sign-in.
 * Run `npm run db:migrate` and `npm run db:seed` first.
 */
import { parseArgs } from 'node:util';
import { createEmployeeSchema } from '@spera-tea/shared';
import { loadDotEnvFile, loadEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { createDeps } from '../deps.js';
import { consoleLogger } from '../lib/logger.js';
import { CASE_INSENSITIVE, Department, Role, User } from '../models/index.js';
import { audit } from '../services/audit.js';
import { generateTemporaryPassword } from '../services/passwords.js';
import { inTransaction } from '../services/rbac.js';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    'employee-id': { type: 'string' },
    role: { type: 'string', default: 'Admin' },
    department: { type: 'string', default: 'Administration' },
  },
});

loadDotEnvFile();
const logger = consoleLogger;

try {
  const env = loadEnv();
  const deps = createDeps(env, logger);
  await connectDatabase(env, { logger });

  const role = await Role.findOne({ name: values.role }).collation(CASE_INSENSITIVE).lean();
  const dept = await Department.findOne({ name: values.department }).collation(CASE_INSENSITIVE).lean();
  if (!role || !dept) throw new Error(`Role "${values.role}" or department "${values.department}" not found. Run db:seed first.`);

  const input = createEmployeeSchema.parse({
    email: values.email,
    fullName: values.name,
    employeeId: values['employee-id'],
    departmentId: String(dept._id),
    roleIds: [String(role._id)],
  });
  if (await User.exists({ email: input.email })) throw new Error('A user with this email already exists.');

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await deps.hasher.hash(temporaryPassword);
  await inTransaction(async () => {
    const [user] = await User.create([{ ...input, passwordHash, mustChangePassword: true, status: 'ACTIVE' }]);
    await audit(undefined, { actorId: null, action: 'ADMIN_BOOTSTRAPPED', targetType: 'user', targetId: String(user!._id), changes: { email: input.email, role: role.name } });
  });
  // Shown once on the operator's console; never logged.
  process.stdout.write(`\nAdministrator created: ${input.email}\nTemporary password (shown once): ${temporaryPassword}\n\n`);
  await disconnectDatabase();
} catch (err) {
  logger.error('create-admin failed', { error: err instanceof Error ? err.message : String(err) });
  await disconnectDatabase().catch(() => {});
  process.exitCode = 1;
}
