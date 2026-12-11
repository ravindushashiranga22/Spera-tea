import { describe, expect, it } from 'vitest';
import { isNotificationEvent, isTeaRequestEvent } from '../src/realtime.js';

const id = 'a'.repeat(24);
const requestEvent = { eventId: 'e1', at: '2026-12-10T10:00:00.000Z', requestId: id, requestNo: 1001, status: 'READY', version: 4 };
const note = {
  eventId: 'e2',
  at: '2026-12-10T10:00:00.000Z',
  notification: { id, type: 'REQUEST_STATUS_CHANGED', requestId: id, status: 'READY', title: 'Your tea is ready', readAt: null, createdAt: '2026-12-10T10:00:00.000Z' },
};

describe('socket payload guards', () => {
  it('accept well-formed events', () => {
    expect(isTeaRequestEvent(requestEvent)).toBe(true);
    expect(isNotificationEvent(note)).toBe(true);
    // A sign-up notice has no tea request attached.
    expect(isNotificationEvent({ ...note, notification: { id, type: 'ACCOUNT_REGISTERED', title: 'New account waiting for approval', body: 'Ravindu signed up.', readAt: null, createdAt: note.at } })).toBe(true);
  });

  it('reject malformed or hostile events', () => {
    expect(isTeaRequestEvent(null)).toBe(false);
    expect(isTeaRequestEvent([requestEvent])).toBe(false);
    expect(isTeaRequestEvent({ ...requestEvent, status: 'HACKED' })).toBe(false);
    expect(isTeaRequestEvent({ ...requestEvent, requestId: { $ne: 1 } })).toBe(false);
    expect(isTeaRequestEvent({ ...requestEvent, eventId: 'x'.repeat(65) })).toBe(false);
    expect(isTeaRequestEvent({ ...requestEvent, version: 1.5 })).toBe(false);
    expect(isNotificationEvent({ ...note, notification: { ...note.notification, type: 'ADMIN' } })).toBe(false);
    expect(isNotificationEvent({ ...note, notification: { ...note.notification, title: 't'.repeat(121) } })).toBe(false);
    expect(isNotificationEvent({ ...note, notification: { ...note.notification, body: 42 } })).toBe(false);
    expect(isNotificationEvent({ eventId: 'e3', at: 'x' })).toBe(false);
  });
});
