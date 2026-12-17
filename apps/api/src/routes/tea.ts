import {
  cancelTeaRequestSchema,
  createTeaItemSchema,
  createTeaRequestSchema,
  teaItemListQuerySchema,
  teaRequestListQuerySchema,
  updateTeaItemSchema,
  markTeaRequestSeenSchema,
  updateTeaRequestStatusSchema,
} from '@spera-tea/shared';
import { idParams, sessionRoute, type RouteDef } from '../http/route.js';
import { createTeaItem, listTeaItems, updateTeaItem } from '../services/teaItems.js';
import { cancelTeaRequest, createTeaRequest, getTeaRequest, listTeaRequests, markTeaRequestSeen, updateTeaRequestStatus } from '../services/teaRequests.js';

export function teaItemRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/tea-items', tag: 'Tea items',
      summary: 'The tea menu (active items). includeInactive=true needs MANAGE_TEA_MENU.',
      query: teaItemListQuerySchema,
      async handler({ auth, query }) {
        const includeInactive = query.includeInactive === true && auth.permissions.has('MANAGE_TEA_MENU');
        return { body: await listTeaItems(includeInactive) };
      },
    }),
    sessionRoute({
      method: 'post', path: '/tea-items', tag: 'Tea items', summary: 'Add a menu item.',
      permissions: ['MANAGE_TEA_MENU'], body: createTeaItemSchema,
      async handler({ req, auth, body }) { return { status: 201, body: await createTeaItem(auth, body, req) }; },
    }),
    sessionRoute({
      method: 'put', path: '/tea-items/:id', tag: 'Tea items', summary: 'Edit a menu item, its availability or limits.',
      permissions: ['MANAGE_TEA_MENU'], params: idParams, body: updateTeaItemSchema,
      async handler({ req, auth, params, body }) { return { body: await updateTeaItem(auth, params.id, body, req) }; },
    }),
  ];
}

export function teaRequestRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'post', path: '/tea-requests', tag: 'Tea requests',
      summary: 'Place a tea request for yourself. Checks availability, per-item quantity, duplicates and the open-request limit.',
      permissions: ['CREATE_TEA_REQUEST'], body: createTeaRequestSchema,
      async handler({ auth, body, req, deps }) {
        const created = await createTeaRequest(auth, body);
        // Lifecycle log: identifiers only (no names, items or instructions).
        deps.logger.info('tea request created', { requestId: req.requestId, teaRequestId: created.id, requestNo: created.requestNo, userId: String(auth.user._id) });
        return { status: 201, body: created };
      },
    }),
    sessionRoute({
      method: 'get', path: '/tea-requests', tag: 'Tea requests',
      summary: 'List requests. scope=mine needs VIEW_OWN_REQUESTS; scope=all needs VIEW_ALL_REQUESTS.',
      anyPermission: ['VIEW_OWN_REQUESTS', 'VIEW_ALL_REQUESTS'], query: teaRequestListQuerySchema,
      async handler({ auth, query }) { return { body: await listTeaRequests(auth, query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/tea-requests/:id', tag: 'Tea requests',
      summary: 'One request with its status history. Your own (VIEW_OWN_REQUESTS) or any (VIEW_ALL_REQUESTS).',
      anyPermission: ['VIEW_OWN_REQUESTS', 'VIEW_ALL_REQUESTS'], params: idParams,
      async handler({ auth, params }) { return { body: await getTeaRequest(auth, params.id) }; },
    }),
    sessionRoute({
      method: 'patch', path: '/tea-requests/:id/cancel', tag: 'Tea requests',
      summary: 'Cancel your own request while it is still pending.',
      permissions: ['CANCEL_OWN_REQUEST'], params: idParams, body: cancelTeaRequestSchema,
      async handler({ auth, params, body, req, deps }) {
        const updated = await cancelTeaRequest(auth, params.id, body.reason);
        deps.logger.info('tea request status changed', { requestId: req.requestId, teaRequestId: updated.id, requestNo: updated.requestNo, status: updated.status, userId: String(auth.user._id) });
        return { body: updated };
      },
    }),
    sessionRoute({
      method: 'post', path: '/tea-requests/:id/seen', tag: 'Tea requests',
      summary:
        'Tea shop: record that the order has been seen (opened from a notification, opened in the app, or shown on the board). Only the first time counts; the requester sees it live. With open: true and ACCEPT_TEA_REQUEST, a waiting order is also accepted (the requester sees "Done"). Idempotent.',
      permissions: ['MANAGE_TEA_REQUESTS'], params: idParams, body: markTeaRequestSeenSchema,
      async handler({ auth, params, body, req, deps }) {
        const { request, changed, accepted } = await markTeaRequestSeen(auth, params.id, body);
        if (changed) deps.logger.info(accepted ? 'tea request accepted on open' : 'tea request seen', { requestId: req.requestId, teaRequestId: request.id, requestNo: request.requestNo, userId: String(auth.user._id) });
        return { body: request };
      },
    }),
    sessionRoute({
      method: 'patch', path: '/tea-requests/:id/status', tag: 'Tea requests',
      summary:
        'Tea shop: accept, reject (reason required), start preparing, mark ready or delivered. Needs MANAGE_TEA_REQUESTS plus the permission for that step; expectedStatus must match or 409 STALE_STATE.',
      permissions: ['MANAGE_TEA_REQUESTS'], anyPermission: ['ACCEPT_TEA_REQUEST', 'REJECT_TEA_REQUEST', 'UPDATE_REQUEST_STATUS'],
      params: idParams, body: updateTeaRequestStatusSchema,
      async handler({ auth, params, body, req, deps }) {
        const updated = await updateTeaRequestStatus(auth, params.id, body);
        deps.logger.info('tea request status changed', { requestId: req.requestId, teaRequestId: updated.id, requestNo: updated.requestNo, status: updated.status, userId: String(auth.user._id) });
        return { body: updated };
      },
    }),
  ];
}
