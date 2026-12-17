import { describe, expect, it } from 'vitest';
import { isPermissionCode } from '../src/permissions.js';
import {
  OPEN_STATUSES,
  REQUEST_STATUSES,
  TERMINAL_STATUSES,
  TRANSITIONS,
  findTransition,
  isTerminal,
  nextStatuses,
} from '../src/status.js';

describe('request status machine', () => {
  it('follows the happy path PENDING → ACCEPTED → PREPARING → READY → DELIVERED', () => {
    const path = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED'] as const;
    for (let i = 0; i < path.length - 1; i++) {
      expect(findTransition(path[i]!, path[i + 1]!)).toBeDefined();
    }
  });

  it('lets the tea shop deliver an accepted order in one step (the two-column board)', () => {
    expect(findTransition('ACCEPTED', 'DELIVERED')).toMatchObject({ permission: 'UPDATE_REQUEST_STATUS', actor: 'queue' });
    expect(nextStatuses('ACCEPTED')[0]).toBe('DELIVERED');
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
