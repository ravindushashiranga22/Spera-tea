import { describe, expect, it } from 'vitest';
import {
  ADMIN_CORE_PERMISSIONS,
  PERMISSION_CATALOG,
  PERMISSION_CODES,
  type PermissionCode,
  countsAsTeaShop,
  effectivePermissions,
  isPermissionCode,
} from '../src/permissions.js';

describe('permission catalog', () => {
  it('has unique, well-formed codes with descriptions', () => {
    expect(new Set(PERMISSION_CODES).size).toBe(PERMISSION_CODES.length);
    for (const p of PERMISSION_CATALOG) {
      expect(p.code).toMatch(/^[A-Z][A-Z0-9_]{2,63}$/);
      expect(p.description.length).toBeGreaterThan(0);
    }
  });

  it('contains every permission required by the brief', () => {
    const required = [
      'CREATE_TEA_REQUEST', 'VIEW_OWN_REQUESTS', 'VIEW_ALL_REQUESTS', 'CANCEL_OWN_REQUEST',
      'MANAGE_TEA_REQUESTS', 'ACCEPT_TEA_REQUEST', 'REJECT_TEA_REQUEST', 'UPDATE_REQUEST_STATUS',
      'MANAGE_EMPLOYEES', 'MANAGE_ROLES', 'MANAGE_PERMISSIONS', 'MANAGE_DEPARTMENTS',
      'MANAGE_TEA_MENU', 'VIEW_REPORTS', 'MANAGE_SYSTEM_SETTINGS', 'VIEW_AUDIT_LOGS',
    ];
    expect([...PERMISSION_CODES].sort()).toEqual(required.sort());
  });

  it('admin core permissions are catalog codes', () => {
    for (const c of ADMIN_CORE_PERMISSIONS) expect(isPermissionCode(c)).toBe(true);
  });

  it('isPermissionCode rejects unknown values', () => {
    expect(isPermissionCode('MANAGE_EVERYTHING')).toBe(false);
    expect(isPermissionCode(undefined)).toBe(false);
    expect(isPermissionCode('create_tea_request')).toBe(false);
  });
});

describe('countsAsTeaShop', () => {
  it('is someone who works the queue and is not an administrator', () => {
    expect(countsAsTeaShop(new Set<PermissionCode>(['MANAGE_TEA_REQUESTS', 'ACCEPT_TEA_REQUEST']))).toBe(true);
    expect(countsAsTeaShop(new Set<PermissionCode>(['MANAGE_TEA_REQUESTS', 'ACCEPT_TEA_REQUEST', 'MANAGE_ROLES']))).toBe(false);
    expect(countsAsTeaShop(new Set<PermissionCode>(['CREATE_TEA_REQUEST']))).toBe(false);
  });
});

describe('effectivePermissions', () => {
  it('unions active roles and ignores inactive roles and unknown codes', () => {
    const perms = effectivePermissions([
      { isActive: true, permissionCodes: ['CREATE_TEA_REQUEST', 'VIEW_OWN_REQUESTS'] },
      { isActive: true, permissionCodes: ['VIEW_OWN_REQUESTS', 'NOT_A_CODE'] },
      { isActive: false, permissionCodes: ['MANAGE_ROLES'] },
    ]);
    expect([...perms].sort()).toEqual(['CREATE_TEA_REQUEST', 'VIEW_OWN_REQUESTS']);
  });

  it('is empty for no roles', () => {
    expect(effectivePermissions([]).size).toBe(0);
  });
});
