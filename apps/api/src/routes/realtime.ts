import { sessionRoute, type RouteDef } from '../http/route.js';
import { issueRealtimeTicket } from '../services/sessions.js';

/**
 * Live-connection ticket. Needed only when the browser opens Socket.IO directly to the API's domain (web app
 * hosted elsewhere): the session cookie belongs to the web app's domain and is not sent there. The request
 * itself goes through the web app (cookie + Origin check), so only the signed-in user can get a ticket.
 */
export function realtimeRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'post', path: '/realtime/ticket', tag: 'Realtime',
      summary: 'A single-use ticket (valid 60 s) for opening the live connection directly to the API.',
      async handler({ auth }) { return { body: await issueRealtimeTicket(auth.tokenHash) }; },
    }),
  ];
}
