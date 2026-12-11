import { notificationListQuerySchema } from '@spera-tea/shared';
import { idParams, sessionRoute, type RouteDef } from '../http/route.js';
import { listNotifications, markAllRead, markRead, unreadCount } from '../services/notifications.js';

/** Every signed-in user has an inbox; each route only ever touches the caller's own notifications. */
export function notificationRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/notifications', tag: 'Notifications', summary: 'Your notifications, newest first.',
      query: notificationListQuerySchema,
      async handler({ auth, query }) { return { body: await listNotifications(auth, query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/notifications/unread-count', tag: 'Notifications', summary: 'How many of your notifications are unread.',
      async handler({ auth }) { return { body: await unreadCount(auth) }; },
    }),
    sessionRoute({
      method: 'patch', path: '/notifications/read-all', tag: 'Notifications', summary: 'Mark all your notifications read.',
      async handler({ auth }) { return { body: await markAllRead(auth) }; },
    }),
    sessionRoute({
      method: 'patch', path: '/notifications/:id/read', tag: 'Notifications', summary: 'Mark one of your notifications read.',
      params: idParams,
      async handler({ auth, params }) { return { body: await markRead(auth, params.id) }; },
    }),
  ];
}
