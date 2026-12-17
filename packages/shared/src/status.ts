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

/**
 * An order is open only while it waits: the tea shop opening it accepts it, and Accepted is the end of an order
 * (docs/order-seen.md). Preparing, Ready and Delivered are no longer reached; orders already in them are kept as
 * they are in the database and shown as Accepted (see `displayStatus`).
 */
export const OPEN_STATUSES: readonly RequestStatus[] = ['PENDING'];
export const TERMINAL_STATUSES: readonly RequestStatus[] = ['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'REJECTED', 'CANCELLED'];
/** Orders the tea shop took on: Accepted, and older ones that went on to Preparing, Ready or Delivered. */
export const SERVED_STATUSES: readonly RequestStatus[] = ['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED'];
/** The statuses people see and filter by. */
export const SHOWN_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED'] as const;
export type ShownStatus = (typeof SHOWN_STATUSES)[number];

/** How a stored status is shown: older Preparing, Ready and Delivered orders read as Accepted. */
export function displayStatus(status: RequestStatus): ShownStatus {
  return (SERVED_STATUSES as readonly string[]).includes(status) ? 'ACCEPTED' : (status as ShownStatus);
}

/** A status filter as stored: Accepted also finds older Preparing, Ready and Delivered orders. */
export function expandStatusFilter(statuses: readonly RequestStatus[]): RequestStatus[] {
  return [...new Set(statuses.flatMap((s) => (s === 'ACCEPTED' ? [...SERVED_STATUSES] : [s])))];
}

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
  // Accepted is the end of an order: there is no Preparing, Ready or Delivered step any more.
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
