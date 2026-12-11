import { notificationListQuerySchema, pushSubscribeSchema, pushUnsubscribeSchema } from '@spera-tea/shared';
import { idParams, sessionRoute, type RouteDef } from '../http/route.js';
import { listNotifications, markAllRead, markRead, unreadCount } from '../services/notifications.js';
import { pushConfig, sendTestPush, subscribe, unsubscribe } from '../services/push.js';

/** Every signed-in user has an inbox; each route only ever touches the caller's own notifications. */
export function notificationRoutes(): RouteDef[] {
  return [
    // Web Push: every signed-in user manages their own devices; no privilege needed, as with the inbox.
    sessionRoute({
      method: 'get', path: '/notifications/vapid-public-key', tag: 'Notifications',
      summary: 'Whether phone notifications are set up, and the public key browsers subscribe with.',
      async handler() { return { body: pushConfig() }; },
    }),
    sessionRoute({
      method: 'post', path: '/notifications/push/subscribe', tag: 'Notifications',
      summary: 'Turn on phone notifications for this browser (its PushSubscription).',
      body: pushSubscribeSchema,
      async handler({ auth, body, req }) { return { body: await subscribe(auth, body, req.get('user-agent')) }; },
    }),
    sessionRoute({
      method: 'post', path: '/notifications/push/unsubscribe', tag: 'Notifications',
      summary: 'Turn off phone notifications for this browser.',
      body: pushUnsubscribeSchema,
      async handler({ auth, body }) { return { body: await unsubscribe(auth, body.endpoint) }; },
    }),
    sessionRoute({
      method: 'post', path: '/notifications/push/test', tag: 'Notifications',
      summary: 'Send a test notification to your own devices.',
      async handler({ auth }) { return { body: await sendTestPush(auth) }; },
    }),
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
