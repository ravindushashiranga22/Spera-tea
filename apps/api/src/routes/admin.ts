import {
  assignRolesSchema,
  createDepartmentSchema,
  createEmployeeSchema,
  createRoleSchema,
  departmentListQuerySchema,
  departmentStatusSchema,
  employeeListQuerySchema,
  employeeStatusSchema,
  paginationQuerySchema,
  permissionCodeSchema,
  roleListQuerySchema,
  setRolePermissionsSchema,
  updateDepartmentSchema,
  updateEmployeeSchema,
  updatePermissionSchema,
  updateRoleSchema,
} from '@spera-tea/shared';
import { z } from 'zod';
import { idParams, sessionRoute, type RouteDef } from '../http/route.js';
import { createDepartment, listDepartments, updateDepartment } from '../services/departments.js';
import {
  createEmployee,
  getEmployee,
  listEmployees,
  resetEmployeePassword,
  setEmployeeRoles,
  setEmployeeStatus,
  updateEmployee,
} from '../services/employees.js';
import { listPermissions, updatePermissionDescription } from '../services/permissions.js';
import {
  createRole,
  deleteRole,
  getRole,
  listRoleUsers,
  listRoles,
  setRolePermissions,
  updateRole,
} from '../services/roles.js';

const codeParams = z.strictObject({ code: permissionCodeSchema });

export function employeeRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/employees', tag: 'Employees', summary: 'Search and filter employees.',
      permissions: ['MANAGE_EMPLOYEES'], query: employeeListQuerySchema,
      async handler({ query }) { return { body: await listEmployees(query) }; },
    }),
    sessionRoute({
      method: 'post', path: '/employees', tag: 'Employees',
      summary: 'Create an employee. Returns a one-time temporary password. Assigning roles also needs MANAGE_ROLES.',
      permissions: ['MANAGE_EMPLOYEES'], body: createEmployeeSchema,
      async handler({ req, auth, body, deps }) { return { status: 201, body: await createEmployee(auth, body, deps.hasher, req) }; },
    }),
    sessionRoute({
      method: 'get', path: '/employees/:id', tag: 'Employees', summary: 'Get one employee.',
      permissions: ['MANAGE_EMPLOYEES'], params: idParams,
      async handler({ params }) { return { body: await getEmployee(params.id) }; },
    }),
    sessionRoute({
      method: 'put', path: '/employees/:id', tag: 'Employees', summary: 'Edit profile fields and department.',
      permissions: ['MANAGE_EMPLOYEES'], params: idParams, body: updateEmployeeSchema,
      async handler({ req, auth, params, body }) { return { body: await updateEmployee(auth, params.id, body, req) }; },
    }),
    sessionRoute({
      method: 'patch', path: '/employees/:id/status', tag: 'Employees',
      summary: 'Activate or deactivate. Deactivation signs the user out everywhere. Last-admin guarded.',
      permissions: ['MANAGE_EMPLOYEES'], params: idParams, body: employeeStatusSchema,
      async handler({ req, auth, params, body }) { return { body: await setEmployeeStatus(auth, params.id, body.status, req) }; },
    }),
    sessionRoute({
      method: 'put', path: '/employees/:id/roles', tag: 'Employees',
      summary: 'Replace the employee\'s roles. Grant ceiling and last-admin guarded.',
      permissions: ['MANAGE_ROLES'], params: idParams, body: assignRolesSchema,
      async handler({ req, auth, params, body }) { return { body: await setEmployeeRoles(auth, params.id, body.roleIds, req) }; },
    }),
    sessionRoute({
      method: 'post', path: '/employees/:id/reset-password', tag: 'Employees',
      summary: 'Issue a one-time temporary password and sign the user out everywhere.',
      permissions: ['MANAGE_EMPLOYEES'], params: idParams,
      async handler({ req, auth, params, deps }) { return { body: await resetEmployeePassword(auth, params.id, deps.hasher, req) }; },
    }),
  ];
}

export function roleRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/roles', tag: 'Roles', summary: 'List roles with the number of employees holding each.',
      permissions: ['MANAGE_ROLES'], query: roleListQuerySchema,
      async handler({ query }) { return { body: await listRoles(query) }; },
    }),
    sessionRoute({
      method: 'post', path: '/roles', tag: 'Roles', summary: 'Create a role. Giving it permissions also needs MANAGE_PERMISSIONS.',
      permissions: ['MANAGE_ROLES'], body: createRoleSchema,
      async handler({ req, auth, body }) { return { status: 201, body: await createRole(auth, body, req) }; },
    }),
    sessionRoute({
      method: 'get', path: '/roles/:id', tag: 'Roles', summary: 'Get one role.',
      permissions: ['MANAGE_ROLES'], params: idParams,
      async handler({ params }) { return { body: await getRole(params.id) }; },
    }),
    sessionRoute({
      method: 'put', path: '/roles/:id', tag: 'Roles', summary: 'Rename, describe, activate/deactivate or open for sign-up. Last-admin guarded.',
      permissions: ['MANAGE_ROLES'], params: idParams, body: updateRoleSchema,
      async handler({ req, auth, params, body }) { return { body: await updateRole(auth, params.id, body, req) }; },
    }),
    sessionRoute({
      method: 'put', path: '/roles/:id/permissions', tag: 'Roles', summary: 'Replace the role\'s permission set. Grant ceiling and last-admin guarded.',
      permissions: ['MANAGE_PERMISSIONS'], params: idParams, body: setRolePermissionsSchema,
      async handler({ req, auth, params, body }) { return { body: await setRolePermissions(auth, params.id, body.permissionCodes, req) }; },
    }),
    sessionRoute({
      method: 'get', path: '/roles/:id/users', tag: 'Roles', summary: 'Employees holding the role.',
      permissions: ['MANAGE_ROLES'], params: idParams, query: paginationQuerySchema,
      async handler({ params, query }) { return { body: await listRoleUsers(params.id, query) }; },
    }),
    sessionRoute({
      method: 'delete', path: '/roles/:id', tag: 'Roles', summary: 'Delete a role nobody holds.',
      permissions: ['MANAGE_ROLES'], params: idParams,
      async handler({ req, auth, params }) { await deleteRole(auth, params.id, req); return undefined; },
    }),
    sessionRoute({
      method: 'get', path: '/permissions', tag: 'Permissions', summary: 'The permission catalog with descriptions.',
      anyPermission: ['MANAGE_ROLES', 'MANAGE_PERMISSIONS'],
      async handler() { return { body: await listPermissions() }; },
    }),
    sessionRoute({
      method: 'patch', path: '/permissions/:code', tag: 'Permissions', summary: 'Edit a permission\'s description.',
      permissions: ['MANAGE_PERMISSIONS'], params: codeParams, body: updatePermissionSchema,
      async handler({ req, auth, params, body }) { return { body: await updatePermissionDescription(auth, params.code, body.description, req) }; },
    }),
  ];
}

export function departmentRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/departments', tag: 'Departments',
      summary: 'Active departments (any signed-in user). includeInactive=true needs MANAGE_DEPARTMENTS.',
      query: departmentListQuerySchema,
      async handler({ auth, query }) {
        const includeInactive = query.includeInactive === true && auth.permissions.has('MANAGE_DEPARTMENTS');
        return { body: await listDepartments(includeInactive) };
      },
    }),
    sessionRoute({
      method: 'post', path: '/departments', tag: 'Departments', summary: 'Create a department.',
      permissions: ['MANAGE_DEPARTMENTS'], body: createDepartmentSchema,
      async handler({ req, auth, body }) { return { status: 201, body: await createDepartment(auth, body, req) }; },
    }),
    sessionRoute({
      method: 'put', path: '/departments/:id', tag: 'Departments', summary: 'Edit a department.',
      permissions: ['MANAGE_DEPARTMENTS'], params: idParams, body: updateDepartmentSchema,
      async handler({ req, auth, params, body }) { return { body: await updateDepartment(auth, params.id, body, req) }; },
    }),
    sessionRoute({
      method: 'patch', path: '/departments/:id/status', tag: 'Departments', summary: 'Activate or deactivate a department.',
      permissions: ['MANAGE_DEPARTMENTS'], params: idParams, body: departmentStatusSchema,
      async handler({ req, auth, params, body }) { return { body: await updateDepartment(auth, params.id, body, req) }; },
    }),
  ];
}
