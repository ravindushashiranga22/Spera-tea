import type { Request } from 'express';
import { notFound } from '../lib/errors.js';
import { CASE_INSENSITIVE, Department } from '../models/index.js';
import { audit, diff } from './audit.js';
import type { AuthContext } from './authContext.js';
import { toDepartmentDto } from './dto.js';
import { inTransaction } from './rbac.js';

export async function listDepartments(includeInactive: boolean) {
  const docs = await Department.find(includeInactive ? {} : { isActive: true })
    .collation(CASE_INSENSITIVE)
    .sort({ name: 1 })
    .lean();
  return docs.map(toDepartmentDto);
}

export async function createDepartment(actor: AuthContext, input: { name: string; description?: string | undefined }, req: Request) {
  return inTransaction(async () => {
    const [d] = await Department.create([{ ...input, isActive: true }]);
    await audit(req, {
      actorId: actor.user._id,
      action: 'DEPARTMENT_CREATED',
      targetType: 'department',
      targetId: String(d!._id),
      changes: { name: input.name },
    });
    return toDepartmentDto(d!.toObject());
  });
}

export async function updateDepartment(
  actor: AuthContext,
  id: string,
  input: { name?: string | undefined; description?: string | undefined; isActive?: boolean | undefined },
  req: Request,
) {
  return inTransaction(async () => {
    const before = await Department.findById(id).lean();
    if (!before) throw notFound('Department');
    const after = await Department.findByIdAndUpdate(id, { $set: input }, { returnDocument: 'after', runValidators: true }).lean();
    await audit(req, {
      actorId: actor.user._id,
      action: input.isActive === undefined ? 'DEPARTMENT_UPDATED' : input.isActive ? 'DEPARTMENT_ACTIVATED' : 'DEPARTMENT_DEACTIVATED',
      targetType: 'department',
      targetId: id,
      changes: diff({ ...before }, { ...input }),
    });
    return toDepartmentDto(after!);
  });
}
