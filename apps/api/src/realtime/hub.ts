import type { NotificationEvent, TeaRequestEvent } from '@spera-tea/shared';

/**
 * What the rest of the API needs from the real-time layer. Services call it only AFTER their change is
 * committed. Without a socket server attached (CLI scripts, most tests) it is a no-op.
 */
export interface RealtimeHub {
  toQueue(event: string, payload: TeaRequestEvent): void;
  toUser(userId: string, event: string, payload: TeaRequestEvent | NotificationEvent): void;
  /** Sign-out: drop sockets opened with this session. */
  disconnectSession(tokenHash: string): void;
  /** Re-check session, account status and permissions of a user's sockets (roles/status changed). */
  revalidateUser(userId: string): void;
  /** Re-check every socket (a role's permissions changed). */
  revalidateAll(): void;
}

const noop: RealtimeHub = {
  toQueue() {},
  toUser() {},
  disconnectSession() {},
  revalidateUser() {},
  revalidateAll() {},
};

let current: RealtimeHub = noop;

export const realtime = (): RealtimeHub => current;

export function setRealtimeHub(hub: RealtimeHub | null): void {
  current = hub ?? noop;
}
