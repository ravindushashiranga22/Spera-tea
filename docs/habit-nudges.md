# Usual-drink suggestions (habit nudges)

When someone usually orders a drink at about the same time and hasn't ordered yet today, the app sends them one
gentle reminder, for example: "Looks like your usual 08:00 Black Coffee hasn't been ordered today. Want to place
it?" They can change the drink, the number of cups or the note before confirming, or press **Not today**.
**Nothing is ever ordered without the person confirming.**

## What was there before (audit)

| Area | Finding | Decision |
|---|---|---|
| Orders (`teaRequests`) | Items (drink snapshot + quantity), a free-text note, status history, `createdAt`. Indexed by `{requestedBy, createdAt}`. | Habits are read from these; no new order fields. |
| Menu (`teaItems`) | `isActive` (on the menu), `isAvailable` (in stock), `maxQuantityPerRequest`. No sugar or add-on options. | "Customise" means change the drink, cups or note. |
| Users | `preferredLanguage`, roles, status. | New `habitNudgesOptOut` flag (missing = not opted out). |
| Scheduling | Nothing scheduled ran in the API. | A plain `setInterval` in the API process, every 5 minutes; no new library. |
| Notifications | In-app bell + toast over Socket.IO; Web Push for order updates; text written in each person's language. No Telegram. | New `HABIT_NUDGE` notification on the same channels. |
| Time zone | None stored; reports took one per query. | New office settings: time zone (default Asia/Colombo), weekdays only, hours 7–18. |

## The rules

All numbers are in `HABIT_RULES` (`packages/shared/src/schemas/habits.ts`).

1. **Looking back**: delivered, pending and in-progress orders of the last **30 days**. Cancelled and rejected
   orders don't count.
2. **A habit** is one drink ordered within **±45 minutes** of the same time of day on at least **3 different days**.
   Two cups on one morning count as one day. The habit time is the middle (median) order time, rounded to
   5 minutes. One drink can have two habits (morning and afternoon).
3. **One suggestion per tea break**: if two drinks are habits within 45 minutes of each other, the one ordered on
   more days wins (then the more recent one).
4. **Weekdays**: if every order behind a habit was on Monday–Friday, it is never suggested at the weekend.
5. **When a suggestion is sent**: between **15 and 45 minutes after** the habit time, inside office hours, only if
   the person has **not ordered anything** today since 45 minutes before the habit time (ordering a different drink
   counts: they swapped). The drink must still be on the menu (out of stock is fine; they can choose another).
6. **Once a day**: each habit is suggested at most once per office-local day. A unique database index on
   `(userId, day, habitKey)` guarantees this even if two servers check at the same moment.
7. **Who**: active people whose roles give `CREATE_TEA_REQUEST` (checked by privilege, never by role name), who
   have not switched suggestions off, while the office setting is on.

The detection is a pure function (`detectHabits` in `apps/api/src/services/habits.ts`), so it gives the same answer
every time for the same orders.

## Where it shows

- **Dashboard card** (`components/tea/habit-nudge.tsx`): "Your usual Milk Tea?" with a drink picker (current menu,
  out-of-stock drinks marked and not selectable), a cups stepper (limited by the drink's maximum), the note
  (pre-filled with the last one used), **Confirm & order** and **Not today**. The card disappears when the person
  orders anything after the suggestion was sent, so ordering from the normal menu also closes it.
- **Bell, toast and phone push**: the same text, in the person's language (English, Sinhala, Tamil). Push opens
  the dashboard; it expires after 30 minutes, so a phone that was off does not get a stale reminder.
- **"Usual-drink suggestions" card**: each person's own on/off switch and the routines the app has noticed, so a
  suggestion is never a mystery. Turning it off also closes today's open suggestions.
- **Admin → Settings**: switch the feature off for everyone, and set the office time zone, weekdays-only and
  hours. Changes are audited like every other setting.

**Confirm & order** goes through the normal order code (`createTeaRequest`): menu, stock, per-drink limit,
duplicate and open-request limit all apply, and the tea shop sees an ordinary request. The suggestion is claimed
first, so a double click cannot order twice; if the order is refused (say the drink ran out), the suggestion is
reopened so the person can pick something else.

## Running it

- The check runs inside the API every 5 minutes (`services/habitScheduler.ts`), started in `server.ts` and stopped
  on shutdown. On Render's free plan the API must be awake: the UptimeRobot ping already keeps it awake
  ([deploy guide](deploy-vercel-render.md)). If the API sleeps, a suggestion whose 15–45 minute window passes
  while it sleeps is simply not sent.
- No data migration is needed. Existing settings read the new fields as their defaults; existing users count as
  not opted out. `npm run db:migrate` (run by the Render build) creates the `habitNudges` collection and indexes.

## How to test

### Automated

```
npm run test -w @spera-tea/api -- habits
npm run test -w @spera-tea/web -- habit-nudge
```

- `apps/api/test/habits.test.ts`: detection rules (3 days, ±45 min, cancelled ignored, 30-day window, morning
  and afternoon, strongest drink wins, weekday pattern, usual quantity and note, order independence) and office
  hours in the office time zone.
- `apps/api/test/habits.api.test.ts`: with the clock frozen at a Monday 08:20, the scheduled check sends one
  suggestion in the person's language and never repeats it; nothing is sent too early, too late, at the weekend,
  outside hours, when switched off, when opted out, after an earlier order, for a withdrawn drink or for someone
  who can no longer order; confirm with a swapped drink creates a normal pending request; a refused order reopens
  the suggestion; Not today places no order; someone else's suggestion answers 404; settings validation.
- `apps/web/src/components/tea/habit-nudge.test.tsx`: the card starts from the usual order, orders only on
  confirm with the person's changes, refuses an out-of-stock drink, and dismisses without ordering.

### By hand (local development only)

The script below writes made-up orders and **refuses to run with `NODE_ENV=production`**. Point `apps/api/.env`
at a development database first.

1. Give someone a habit: delivered orders of one drink at about one time on the last 3 weekdays.
   ```
   npm run habits:simulate -w @spera-tea/api -- --email someone@spera.local --item "Milk Tea" --time 10:00 --quantity 2
   ```
2. Run the check as if it were 20 minutes after that time today:
   ```
   npm run habits:simulate -w @spera-tea/api -- --check-at 10:20
   ```
   It prints `sent: 1`. If it prints `skipped: "OUTSIDE_OFFICE_HOURS"`, today is a weekend or the time is outside
   the office hours in Settings.
3. Sign in as that person and reload the dashboard: the card is at the top and the bell has the notification.
   Change the drink, cups or note and press **Confirm & order** (the tea shop gets a normal request), or press
   **Not today**.
4. To try again the same day, use a different `--time` (each habit is suggested once a day), or another person.

Without the script: order the same drink at about the same time on three different days, then wait until 15–45
minutes after that time on a later day without ordering.

## Privacy

Only the person's own orders are analysed, nothing leaves the database, and the routines are shown to the person
themselves only (`GET /habits/me` answers for the caller). Each person can switch it off; an administrator can
switch it off for the whole office. Suggestions are deleted after 35 days.
