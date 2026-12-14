import { createTeaRequestSchema, habitPreferencesSchema } from '@spera-tea/shared';
import { idParams, sessionRoute, type RouteDef } from '../http/route.js';
import { confirmNudge, dismissNudge, getMyHabits, listTodaysNudges, setHabitPreference } from '../services/habits.js';

/**
 * "Your usual drink?" suggestions (docs/habit-nudges.md). Everything here is about the caller's own orders
 * and suggestions; a suggestion that belongs to someone else answers 404. Only people who may order tea
 * (CREATE_TEA_REQUEST) have habits, so every route needs that privilege.
 */
export function habitRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/habits/me', tag: 'Habits',
      summary: 'Your detected order habits and whether suggestions are on (for you, and for the office).',
      permissions: ['CREATE_TEA_REQUEST'],
      async handler({ auth }) { return { body: await getMyHabits(auth) }; },
    }),
    sessionRoute({
      method: 'put', path: '/habits/preferences', tag: 'Habits',
      summary: 'Turn your own habit suggestions on or off. Off also closes today\'s open suggestions.',
      permissions: ['CREATE_TEA_REQUEST'], body: habitPreferencesSchema,
      async handler({ auth, body }) { return { body: await setHabitPreference(auth, body.enabled) }; },
    }),
    sessionRoute({
      method: 'get', path: '/habits/nudges', tag: 'Habits',
      summary: 'Today\'s open suggestions for you. Hidden once you order anything after one was sent.',
      permissions: ['CREATE_TEA_REQUEST'],
      async handler({ auth }) { return { body: await listTodaysNudges(auth) }; },
    }),
    sessionRoute({
      method: 'post', path: '/habits/nudges/:id/dismiss', tag: 'Habits',
      summary: '"Not today": closes the suggestion without ordering. 409 NUDGE_CLOSED if it was already ordered.',
      permissions: ['CREATE_TEA_REQUEST'], params: idParams,
      async handler({ auth, params }) { return { body: await dismissNudge(auth, params.id) }; },
    }),
    sessionRoute({
      method: 'post', path: '/habits/nudges/:id/confirm', tag: 'Habits',
      summary:
        '"Confirm & order": places the order you chose (any menu items, quantities and note, not only the suggestion) through the normal request rules. 409 NUDGE_CLOSED if already ordered or dismissed.',
      permissions: ['CREATE_TEA_REQUEST'], params: idParams, body: createTeaRequestSchema,
      async handler({ auth, params, body, req, deps }) {
        const result = await confirmNudge(auth, params.id, body);
        // Lifecycle log: identifiers only (no names, items or instructions).
        deps.logger.info('tea request created', { requestId: req.requestId, teaRequestId: result.request.id, requestNo: result.request.requestNo, userId: String(auth.user._id), via: 'habit-nudge' });
        return { status: 201, body: result };
      },
    }),
  ];
}
