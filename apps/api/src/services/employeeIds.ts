import { randomBytes } from 'node:crypto';
import { AppError } from '../lib/errors.js';
import { User } from '../models/index.js';

/**
 * An unused employee ID: the prefix and 8 random hex characters (SU- for sign-ups, EMP- for accounts an
 * administrator creates). The unique index on users.employeeId still guards a race.
 */
export async function freeEmployeeId(prefix: 'SU' | 'EMP'): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const id = `${prefix}-${randomBytes(5).toString('hex').toUpperCase().slice(0, 8)}`;
    if (!(await User.exists({ employeeId: id }))) return id;
  }
  throw new AppError(503, 'INTERNAL_ERROR', 'Could not create the account right now. Please try again.');
}
