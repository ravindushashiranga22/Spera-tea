import { describe, expect, it } from 'vitest';
import {
  emailNameInPassword,
  createEmployeeSchema,
  createRoleSchema,
  createTeaItemSchema,
  createTeaRequestSchema,
  employeeListQuerySchema,
  loginSchema,
  teaRequestListQuerySchema,
  updateTeaRequestStatusSchema,
  changePasswordSchema,
  settingsSchema,
} from '../src/index.js';

const id = (n: number) => n.toString(16).padStart(24, '0');

describe('loginSchema', () => {
  it('normalises the email', () => {
    expect(loginSchema.parse({ email: '  Alice@Example.COM ', password: 'x' }).email).toBe('alice@example.com');
  });
  it('rejects unknown fields such as a client-supplied role', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x', role: 'admin' }).success).toBe(false);
  });
  it('rejects oversize passwords', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x'.repeat(129) }).success).toBe(false);
  });
});

describe('changePasswordSchema', () => {
  it('enforces minimum length and difference', () => {
    expect(changePasswordSchema.safeParse({ currentPassword: 'a', newPassword: 'short' }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: 'same-password-1', newPassword: 'same-password-1' }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: 'old', newPassword: 'a-long-new-password' }).success).toBe(true);
  });
});

describe('createTeaRequestSchema', () => {
  it('accepts a valid request and trims instructions', () => {
    const r = createTeaRequestSchema.parse({ items: [{ teaItemId: id(1), quantity: 2 }], instructions: '  less sugar ' });
    expect(r.instructions).toBe('less sugar');
  });
  it('treats blank instructions as absent', () => {
    expect(createTeaRequestSchema.parse({ items: [{ teaItemId: id(1), quantity: 1 }], instructions: '   ' }).instructions).toBeUndefined();
  });
  it.each([
    ['no items', { items: [] }],
    ['zero quantity', { items: [{ teaItemId: id(1), quantity: 0 }] }],
    ['string quantity', { items: [{ teaItemId: id(1), quantity: '2' }] }],
    ['fractional quantity', { items: [{ teaItemId: id(1), quantity: 1.5 }] }],
    ['quantity above max', { items: [{ teaItemId: id(1), quantity: 21 }] }],
    ['bad id', { items: [{ teaItemId: 'abc', quantity: 1 }] }],
    ['duplicate item', { items: [{ teaItemId: id(1), quantity: 1 }, { teaItemId: id(1), quantity: 1 }] }],
    ['too many lines', { items: [1, 2, 3, 4, 5, 6].map((n) => ({ teaItemId: id(n), quantity: 1 })) }],
    ['client-supplied requester', { items: [{ teaItemId: id(1), quantity: 1 }], requestedBy: id(9) }],
    ['instructions too long', { items: [{ teaItemId: id(1), quantity: 1 }], instructions: 'x'.repeat(301) }],
  ])('rejects %s', (_name, body) => {
    expect(createTeaRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('updateTeaRequestStatusSchema', () => {
  it('requires a reason to reject', () => {
    expect(updateTeaRequestStatusSchema.safeParse({ status: 'REJECTED', expectedStatus: 'PENDING' }).success).toBe(false);
    expect(updateTeaRequestStatusSchema.safeParse({ status: 'REJECTED', expectedStatus: 'PENDING', reason: '  ' }).success).toBe(false);
    expect(updateTeaRequestStatusSchema.safeParse({ status: 'REJECTED', expectedStatus: 'PENDING', reason: 'Out of milk' }).success).toBe(true);
  });
  it('does not accept CANCELLED or PENDING as a target', () => {
    expect(updateTeaRequestStatusSchema.safeParse({ status: 'CANCELLED', expectedStatus: 'PENDING' }).success).toBe(false);
    expect(updateTeaRequestStatusSchema.safeParse({ status: 'PENDING', expectedStatus: 'ACCEPTED' }).success).toBe(false);
  });
});

describe('teaRequestListQuerySchema', () => {
  it('parses query strings with defaults', () => {
    const q = teaRequestListQuerySchema.parse({ status: 'PENDING,ACCEPTED', page: '2' });
    expect(q).toMatchObject({ status: ['PENDING', 'ACCEPTED'], page: 2, pageSize: 20, scope: 'mine', sort: '-createdAt' });
  });
  it('rejects unknown statuses, oversize pages and inverted ranges', () => {
    expect(teaRequestListQuerySchema.safeParse({ status: 'PENDING,EATEN' }).success).toBe(false);
    expect(teaRequestListQuerySchema.safeParse({ pageSize: '1000' }).success).toBe(false);
    expect(teaRequestListQuerySchema.safeParse({ from: '2026-12-10T00:00:00Z', to: '2026-12-01T00:00:00Z' }).success).toBe(false);
  });
});

describe('admin schemas', () => {
  it('createEmployeeSchema defaults roleIds and rejects duplicates', () => {
    const base = { employeeId: 'E-001', fullName: 'Asha Perera', email: 'asha@example.com', departmentId: id(1) };
    expect(createEmployeeSchema.parse(base).roleIds).toEqual([]);
    expect(createEmployeeSchema.safeParse({ ...base, roleIds: [id(2), id(2)] }).success).toBe(false);
    expect(createEmployeeSchema.safeParse({ ...base, password: 'x' }).success).toBe(false);
  });
  it('createRoleSchema accepts only catalog permission codes', () => {
    expect(createRoleSchema.safeParse({ name: 'Night Tea Maker', permissionCodes: ['ACCEPT_TEA_REQUEST'] }).success).toBe(true);
    expect(createRoleSchema.safeParse({ name: 'X', permissionCodes: ['DO_ANYTHING'] }).success).toBe(false);
    expect(createRoleSchema.safeParse({ name: '   ' }).success).toBe(false);
  });
  it('createTeaItemSchema blocks script URLs', () => {
    expect(createTeaItemSchema.safeParse({ name: 'Tea', imageUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(createTeaItemSchema.safeParse({ name: 'Tea', imageUrl: '//evil.example/x.png' }).success).toBe(false);
    expect(createTeaItemSchema.safeParse({ name: 'Tea', imageUrl: '/images/tea.png' }).success).toBe(true);
  });
  it('employeeListQuerySchema whitelists sort fields', () => {
    expect(employeeListQuerySchema.safeParse({ sort: 'passwordHash' }).success).toBe(false);
  });
  it('settingsSchema bounds the open-request limit', () => {
    expect(settingsSchema.safeParse({ maxOpenRequestsPerUser: 0, notificationSoundDefault: true }).success).toBe(false);
  });
});

describe('emailNameInPassword', () => {
  it('names the email word found in the password, in any case', () => {
    expect(emailNameInPassword('ravi@spera.lk', 'Ravi-likes-tea-2026')).toBe('ravi');
    expect(emailNameInPassword('ravi@spera.lk', 'green tea at four')).toBeNull();
  });
  it('skips one- and two-letter email names', () => {
    expect(emailNameInPassword('ab@spera.lk', 'a cab ride to the lab')).toBeNull();
  });
});
