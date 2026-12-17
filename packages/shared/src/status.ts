import type { PermissionCode } from './permissions.js';

/** Tea request lifecycle (docs/database.md#request-status-machine). */
export const REQUEST_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'DELIVERED',
  'REJECTED',
  'CANCELLED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const TERMINAL_STATUSES: readonly RequestStatus[] = ['DELIVERED', 'REJECTED', 'CANCELLED'];
export const OPEN_STATUSES: readonly RequestStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY'];

/**
 * `requester`: only the employee who created the request may perform it.
 * `queue`: any user holding `permission` (tea makers); the actor becomes `assignedTo`.
 */
export type TransitionActor = 'requester' | 'queue';

export interface TransitionRule {
  readonly from: RequestStatus;
  readonly to: RequestStatus;
  readonly permission: PermissionCode;
  readonly actor: TransitionActor;
  readonly reasonRequired: boolean;
}

export const TRANSITIONS: readonly TransitionRule[] = [
  { from: 'PENDING', to: 'ACCEPTED', permission: 'ACCEPT_TEA_REQUEST', actor: 'queue', reasonRequired: false },
  { from: 'PENDING', to: 'REJECTED', permission: 'REJECT_TEA_REQUEST', actor: 'queue', reasonRequired: true },
  { from: 'PENDING', to: 'CANCELLED', permission: 'CANCEL_OWN_REQUEST', actor: 'requester', reasonRequired: false },
  // The tea shop board's two-column flow: an accepted order ("Done" for the employee) is delivered in one tap.
  { from: 'ACCEPTED', to: 'DELIVERED', permission: 'UPDATE_REQUEST_STATUS', actor: 'queue', reasonRequired: false },
  // The longer path is kept so orders already preparing or ready can still be finished.
  { from: 'ACCEPTED', to: 'PREPARING', permission: 'UPDATE_REQUEST_STATUS', actor: 'queue', reasonRequired: false },
  { from: 'PREPARING', to: 'READY', permission: 'UPDATE_REQUEST_STATUS', actor: 'queue', reasonRequired: false },
  { from: 'READY', to: 'DELIVERED', permission: 'UPDATE_REQUEST_STATUS', actor: 'queue', reasonRequired: false },
];

export function findTransition(from: RequestStatus, to: RequestStatus): TransitionRule | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export function nextStatuses(from: RequestStatus): RequestStatus[] {
  return TRANSITIONS.filter((t) => t.from === from).map((t) => t.to);
}

export function isTerminal(status: RequestStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
