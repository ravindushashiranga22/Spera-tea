# Delivery times ("For 09:00")

An employee can ask for their tea **as soon as possible** (the default) or **at a set time later today**, for
example for a 09:00 meeting. The tea shop sees each order's time, the board puts orders in the order they are due,
and the tea makers get a reminder 15 minutes before.

## Ordering

- The order form has a **When** choice: *As soon as possible* or *At a set time*. A set time is picked with quick
  picks (09:00, 10:30, 12:00, 15:00, 16:00, showing only the ones still possible today) or the time field (5-minute
  steps). The summary bar shows "For 09:00" or "As soon as possible".
- A time must be:
  - **today** in the office time zone (Settings → office time zone);
  - **inside office hours** (Settings → office start and end hour, 07:00–18:00 by default);
  - **at least 10 minutes from now** (anything sooner is "as soon as possible").
- The form checks this before sending and the API checks it again. The API answers
  `400 VALIDATION_ERROR` with `details:[{path:"scheduledFor", message:"NOT_TODAY"|"TOO_SOON"|"OUTSIDE_HOURS"}]`.
- A timed order counts toward the open-request limit from the moment it is placed, like any other open order.
- Ordering the same drink twice within a minute is refused as a duplicate only when both are for the same time.

## Where the time shows

A badge on each request: **ASAP**, or **For 09:00** for the employee and **Due 09:00** for the tea shop. It appears
on the dashboard (In progress, Recently finished, timed orders only), My requests, the request details,
Request history, and the tea shop board. While the order is still open the badge changes colour as the time comes:

| State | When | Badge |
|---|---|---|
| Upcoming | more than 15 minutes ahead | blue "For 09:00" / "Due 09:00" |
| Due soon | within 15 minutes | amber "Due soon · 09:00" |
| Due now | from the time until 5 minutes after | orange "Due now · 09:00" |
| Late | more than 5 minutes past the time | red "Late · 09:00" |

Finished orders show the plain grey time.

## The tea shop board

- **Incoming** and **In progress** are sorted by when each order is needed: the delivery time for timed orders,
  the time it was placed for ASAP orders.
- Timed orders that are not due yet (more than 15 minutes ahead) wait under **Later today** at the bottom of
  Incoming, and move up on their own when they come due (the board's clock ticks every 30 seconds).
- Cards that are due soon, due now or late get an amber, orange or red outline. The "waiting over 10 minutes"
  outline applies to ASAP orders only.

## Reminder

Every minute the API (`apps/api/src/services/dueReminders.ts`) looks for open orders (Waiting, Accepted, Preparing)
due within 15 minutes whose reminder has not gone out. Each one is claimed with a conditional update
(`dueReminderSentAt: null → now`), so the reminder goes out once even with several API instances. The tea makers get
a `REQUEST_DUE` notification in the app (bell, sound) and on their phones ("⏰ Due at 09:00: request #1042"),
in their own language. An order placed inside the 15-minute window gets no separate reminder: the "new request"
notification already says "New request #1042 for 09:00". Cancelled, rejected, ready and delivered orders get none.
An order whose time passed more than an hour ago gets none either (`STALE_REMINDER_MS`): the check runs only while
the API is awake, and Render's free plan sleeps, so a server waking the next morning must not remind the tea shop
about yesterday's orders. A server a few minutes late still sends the reminder.

## Data

- `teaRequests.scheduledFor` (Date or `null`) and `teaRequests.dueReminderSentAt` (Date or `null`), with the partial
  index `due_reminders`. Existing orders have no `scheduledFor`, which reads as `null` (as soon as possible), so no
  data migration is needed. `npm run db:migrate` creates the index.
- The request DTO and the `tea-request:*` Socket.IO event carry `scheduledFor` as an ISO string or `null`.

## Rules in one place

`packages/shared/src/schedule.ts`: `SCHEDULE_RULES` (10-minute lead, 5-minute steps, 15-minute reminder, 5-minute
grace), `SCHEDULE_PRESETS`, `scheduleProblem()` (used by the form and the API) and `scheduleState()` (the badge
colours). Office-time arithmetic is in `packages/shared/src/officeTime.ts`.

## Tests

- API `apps/api/test/scheduled.api.test.ts` (11 tests): time arithmetic including summer time, every validation
  case, the stored and returned time, the open limit and duplicates, and the reminder (sent once, only to the
  tea shop, not for ASAP, cancelled, ready, or orders placed inside the window).
- Web `apps/web/src/components/tea/schedule.test.tsx` (6 tests): ASAP by default, a quick pick sends the right
  instant, refusal messages, an empty time, and every badge state.
