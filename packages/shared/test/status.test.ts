import { describe, expect, it } from 'vitest';
import { isPermissionCode } from '../src/permissions.js';
import {
  OPEN_STATUSES,
  REQUEST_STATUSES,
  TERMINAL_STATUSES,
  TRANSITIONS,
  displayStatus,
  expandStatusFilter,
  findTransition,
  isTerminal,
  nextStatuses,
} from '../src/status.js';

describe('request status machine', () => {
  it('follows the happy path PENDING → ACCEPTED, and Accepted is the end of an order', () => {
    expect(findTransition('PENDING', 'ACCEPTED')).toMatchObject({ permission: 'ACCEPT_TEA_REQUEST', actor: 'queue' });
    expect(nextStatuses('ACCEPTED')).toEqual([]);
    expect(isTerminal('ACCEPTED')).toBe(true);
    expect(OPEN_STATUSES).toEqual(['PENDING']);
  });

  it('has no Preparing, Ready or Delivered step any more', () => {
    for (const s of REQUEST_STATUSES) {
      for (const to of ['PREPARING', 'READY', 'DELIVERED'] as const) expect(findTransition(s, to)).toBeUndefined();
    }
  });

  it('shows older Preparing, Ready and Delivered orders as Accepted, and Accepted filters find them', () => {
    for (const s of ['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED'] as const) expect(displayStatus(s)).toBe('ACCEPTED');
    for (const s of ['PENDING', 'REJECTED', 'CANCELLED'] as const) expect(displayStatus(s)).toBe(s);
    expect(expandStatusFilter(['ACCEPTED', 'REJECTED']).sort()).toEqual(['ACCEPTED', 'DELIVERED', 'PREPARING', 'READY', 'REJECTED']);
    expect(expandStatusFilter(['PENDING'])).toEqual(['PENDING']);
  });

  it('allows reject and cancel only from PENDING', () => {
    for (const s of REQUEST_STATUSES) {
      expect(Boolean(findTransition(s, 'REJECTED'))).toBe(s === 'PENDING');
      expect(Boolean(findTransition(s, 'CANCELLED'))).toBe(s === 'PENDING');
    }
  });

  it('requires a reason only for rejection', () => {
    for (const t of TRANSITIONS) expect(t.reasonRequired).toBe(t.to === 'REJECTED');
  });

  it('cancellation is the only requester transition', () => {
    const requesterRules = TRANSITIONS.filter((t) => t.actor === 'requester');
    expect(requesterRules).toHaveLength(1);
    expect(requesterRules[0]).toMatchObject({ to: 'CANCELLED', permission: 'CANCEL_OWN_REQUEST' });
  });

  it('terminal statuses have no outgoing transitions', () => {
    for (const s of TERMINAL_STATUSES) {
      expect(isTerminal(s)).toBe(true);
      expect(nextStatuses(s)).toEqual([]);
    }
  });

  it('rejects skips, self-loops and backward moves', () => {
    expect(findTransition('PENDING', 'READY')).toBeUndefined();
    expect(findTransition('PENDING', 'DELIVERED')).toBeUndefined();
    expect(findTransition('ACCEPTED', 'ACCEPTED')).toBeUndefined();
    expect(findTransition('READY', 'PREPARING')).toBeUndefined();
    expect(findTransition('ACCEPTED', 'PENDING')).toBeUndefined();
  });

  it('open + terminal statuses partition all statuses', () => {
    expect([...OPEN_STATUSES, ...TERMINAL_STATUSES].sort()).toEqual([...REQUEST_STATUSES].sort());
  });

  it('every transition names a catalog permission', () => {
    for (const t of TRANSITIONS) expect(isPermissionCode(t.permission)).toBe(true);
  });
});
