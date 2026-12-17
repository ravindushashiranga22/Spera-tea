# New-order teaser and "Seen" receipts

The tea shop mostly works from a phone. This feature keeps that flow light: a new order arrives as a short
phone notification, one tap opens that order, and the employee who ordered sees, live, that the tea shop has
seen it.

## The flow

1. **Kamal orders a Milk Tea.** His order card shows *Unseen by the tea shop*.
2. **The tea shop's phone buzzes** with a teaser that names no person and no drink, because a lock screen can be
   read by anyone nearby:

   | Language | Title | Body |
   |---|---|---|
   | English | 🔔 New order arrived | Tap to view details. |
   | සිංහල | 🔔 නව ඇණවුමක් ලැබී ඇත | විස්තර බැලීමට ඔබන්න. |
   | தமிழ் | 🔔 புதிய ஆர்டர் வந்துள்ளது | விவரங்களைப் பார்க்கத் தட்டவும். |

   A timed order says "New order for 10:30", and its 15-minute reminder says "⏰ An order is due at 10:30". The
   time is not personal, so it stays in. The language is the tea maker's own.
3. **The tea maker taps it.** The app opens at `/tea-shop?order=<id>`. The order is **accepted** straight away
   (see below) and shown in a **view-only panel**: who ordered it (name, department, employee ID), the drinks,
   the instructions, ASAP or the delivery time, the seen receipt and the history. Closing it returns to the
   board; the address goes back to `/tea-shop`.
4. **Kamal's card changes at once, without a reload:** the badge goes from *Waiting* to **Accepted** and the
   receipt to *Seen by the tea shop at 13:12*, in his language (පිළිගත්තා, ஏற்கப்பட்டது). Cancel disappears, and
   the order moves to *Recently finished*.

## Opening an order accepts it, and Accepted is the end

An order has two steps: **Waiting → Accepted**. There is no Preparing, Ready or Delivered step any more, and
everyone (employee, tea shop, admin) sees the same word, *Accepted*.

When the tea shop **opens** a waiting order (from the phone notification, the in-app bell, or a tap anywhere on
its card on the board), `POST /tea-requests/:id/seen` accepts it through the normal Accept:

- the Seen receipt is recorded (an earlier one stays);
- the history gets one line, *Accepted · by <tea maker>*; `assignedTo` and `completedAt` are set;
- the employee gets the usual "Request #… accepted" notification and one live update. The order no longer counts
  toward their open-order limit.

**Seen and Accepted always go together**: the employee never sees *Seen by the tea shop* next to *Waiting*. A
card merely being on screen, or the board loading, never touches a waiting order.

- It needs `ACCEPT_TEA_REQUEST` (checked on the server; someone without it changes nothing and leaves no
  receipt). Administrators never count as the tea shop, so their views change nothing.
- Repeats are harmless. If two tea makers open it at once, or it was rejected or cancelled a moment before, the
  order keeps the state it has; nothing errors and nothing is recorded twice.
- The status API (`PATCH /tea-requests/:id/status`) accepts only `ACCEPTED` and `REJECTED`; `PREPARING`, `READY`
  and `DELIVERED` are refused as invalid (400).

## Older orders

- **Orders stored as Delivered, Preparing or Ready** stay as they are in the database. Every screen shows them as
  **Accepted**, with the two-step bar, and their history leaves out the Preparing, Ready and Delivered lines. The
  *Accepted* filter finds them too, and reports count them with accepted orders as served
  (`displayStatus` / `expandStatusFilter` in `packages/shared/src/status.ts`).
- **Orders still Waiting but already seen** by the tea shop are made Accepted once, by the database update
  `2026-12-17-accept-seen-waiting-orders` (approved 2026-12-17), which runs with the deploy (`npm run db:migrate`).
  Each is recorded as accepted by the tea maker who saw it, at the time they saw it. It sends no notification and
  deletes nothing.

## Tea shop board

One list, **Incoming**, holding waiting orders, with no buttons on the cards: tapping an order opens and accepts
it, and it moves to **Finished today**. Timed orders not due yet wait under *Later today*. On wide screens the
cards sit two or three to a row. There is no Reject on the board; an employee can still cancel their own waiting
order. Timed orders still get the tea shop's 15-minute reminder after they are accepted.

## Who counts as the tea shop

Only the tea shop's own sighting tells the employee "Seen" or "Done". Someone counts as the tea shop when they
work the queue (`MANAGE_TEA_REQUESTS`) and are **not an administrator** (do not hold `MANAGE_ROLES`). This is
decided by permissions, never by role names: `countsAsTeaShop` in `packages/shared/src/permissions.ts`, applied by
the server (`markTeaRequestSeen`, and the Seen receipt in `updateTeaRequestStatus`) and mirrored by the board so it
does not send pointless requests.

An administrator can still open the Tea shop board, read orders and open order links. None of that marks an order
Seen or Done; the panel just shows the order. One person holding both administrator and tea-maker rights
counts as an administrator.

### Checking it by hand

1. Kamal orders. His card: **Waiting**, *Unseen by the tea shop*.
2. An administrator opens the Tea shop board, leaves the card on screen, opens its details and opens
   `/tea-shop?order=<id>`. Kamal's card still says **Waiting** and *Unseen*.
3. The tea maker taps the phone notification. Kamal's card changes at once to **Done** and *Seen by the tea shop at …*.

## What counts as "seen"

The first of these, while the order is still waiting:

- the tea maker opens it from the phone notification, or from the in-app bell;
- the tea maker opens its details on the board;

The order is accepted in the same step (see above). An order already accepted (for example by an
administrator) is finished and is not marked.

**Orders seen before this rule** (showing *Seen by the tea shop* but still *Waiting*) are made Accepted by the
one-time update described under [Older orders](#older-orders).

Only the first sighting is kept (`seenAt`, `seenBy`). Seeing it again, or by another tea maker, changes nothing
and sends nothing. A cancelled or finished order is never marked.

The employee sees the receipt on their open orders and in the order's details. Their order card is kept short:
order number, drinks, ASAP or the time, the status badge, the receipt and Cancel while allowed. The
Waiting → Accepted stage bar is only in the order's details. Orders the tea shop had already
accepted before this feature existed have no receipt, so they show nothing rather than a false "Unseen".

## Lighter tea shop board on phones

- **No buttons on the cards.** A tap anywhere on a card opens and finishes the order.
- **One reload per change.** Your own tap and its live echo used to reload the board twice; bursts within a
  quarter of a second now cause one reload.
- Seeing an order needs no button: it happens as described above.

## Where it lives

| Part | File |
|---|---|
| Teaser text (en/si/ta) | `packages/shared/src/i18n.ts` → `orderTeaserMessage` |
| `seenAt` / `seenBy` on the order | `apps/api/src/models/teaRequest.ts` ([database.md](database.md#tearequests)) |
| `POST /tea-requests/:id/seen` | `apps/api/src/services/teaRequests.ts` → `markTeaRequestSeen` ([api-contracts.md](api-contracts.md)) |
| Teaser push, order link | `apps/api/src/services/push.ts` → `sendNewRequestInBackground` |
| Live event `teaRequest.seen` | `packages/shared/src/realtime.ts`; the web app treats it like any request event |
| Tap → open the order | `apps/web/public/sw.js` (unchanged path handling), `app/(app)/tea-shop/tea-shop-board.tsx` |
| Open → Seen and Done, one-tap moves | `apps/web/src/components/tea/queue-card.tsx`, `tea-shop-board.tsx` |
| Employee receipt | `SeenReceipt` in `apps/web/src/components/tea/request-status.tsx` |

The in-app bell and its pop-up, which only signed-in tea makers see, keep the full text ("New request #1002 ·
Kamal Perera (Engineering): 2 × Milk Tea").

## Testing it by hand

Use two browsers, or one normal and one private window, so the two people stay signed in at the same time.

1. Sign in as a tea maker. On the tea shop page, turn on **Phone notifications** (Chrome on Android, or the
   installed app on iPhone, iOS 16.4 or later).
2. In the other window, sign in as an employee (Kamal) and order a Milk Tea. His card says *Unseen by the tea
   shop*.
3. The tea maker's phone shows "🔔 New order arrived · Tap to view details": no name, no drink.
4. Tap it. The order opens in a panel with its details.
5. Kamal's card now says **Accepted** and *Seen by the tea shop at …* without refreshing. Switch his language to සිංහල or தமிழ்
   to check the text.
6. Close the panel. The order is already in *Finished today*, and Kamal's order is under *Recently finished*,
   reading **Accepted**. Its details show the two-step bar and no Delivered anywhere. A card that was only shown
   on the board (not opened) is still in **Incoming**; tapping anywhere on it accepts it the same way.

Automated tests: `apps/api/test/seen.api.test.ts`, the teaser and live-event cases in `push.api.test.ts` and
`realtime.api.test.ts`, and `seen-receipt.test.tsx`, `request-detail.test.tsx`, `queue-card.test.tsx` and `sw.test.ts` in the web app.
