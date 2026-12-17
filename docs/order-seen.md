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
3. **The tea maker taps it.** The app opens at `/tea-shop?order=<id>`. The order is marked seen straight away,
   **accepted** for that tea maker if it was still Waiting, and shown in a **view-only panel**: who ordered it (name, department, employee ID), the drinks, the instructions,
   ASAP or the delivery time, the seen receipt and the history. The panel has no Accept or Reject, so a tap on a
   busy phone cannot change the order by accident. Closing it returns to the board, where the order's card keeps
   its buttons; the address goes back to `/tea-shop`.
4. **Kamal's card changes at once, without a reload:** the badge goes from *Waiting* to **Done** and the receipt
   to *Seen by the tea shop at 13:12*. Both are in his language (Done: සම්පූර්ණයි, முடிந்தது). Cancel disappears,
   as for any accepted order. The order stays under *In progress* until the tea shop marks it delivered, then
   moves to *Recently finished*.

## Opening an order accepts it ("Done")

"Done" is what the employee sees for an **Accepted** order: the tea shop has opened it and taken it on. The tea
shop's own screens keep the word *Accepted*. No new status and no data migration.

## Two-column tea shop board

The board has two columns:

| Column | Holds | Card button |
|---|---|---|
| **Incoming** | Waiting orders (the employee sees *Waiting*) | none: tap the card to open it |
| **Ready** | Accepted orders (the employee sees *Done*) | **Mark delivered** |

So an order goes Waiting → Accepted ("Done") → Delivered: opening it (a tap anywhere on its card, or the phone
notification) moves it to Ready, and one tap delivers it. Waiting cards have no Accept or Reject buttons, so a
busy tea maker never has to press them. There is no Reject on the board any more; an employee can still cancel
their own waiting order. The API's accept and reject rules are unchanged. The status rules allow Accepted → Delivered directly (`packages/shared/src/status.ts`,
[database.md](database.md#request-status-machine)). The Preparing and Ready statuses still exist for older orders:
an order already in Preparing shows in the Ready column with **Mark ready**, then **Mark delivered**. The order's
stage bar has three steps: Waiting → Accepted (Done) → Delivered.

Reports keep working, but the "ready" count and "time to ready" stay empty for orders delivered straight from
Accepted, because they skip that step.

A Waiting order is accepted when a tea maker **opens it**: from the phone notification, from the in-app bell, or
by tapping its card on the board (`POST /tea-requests/:id/seen`). **Seen and Done always go together**: the
employee never sees *Seen by the tea shop* next to *Waiting*. A card merely being on screen, or the board loading,
marks nothing, so a board left open never touches orders nobody opened.

- It is the normal Accept step: it needs the `ACCEPT_TEA_REQUEST` permission (checked on the server; someone
  without it leaves no receipt at all), it is recorded in the history as accepted by that tea maker, and the
  employee gets the usual "accepted" notification and live update.
- Repeats are harmless. If two tea makers open it at once, or it was accepted, rejected or cancelled a moment
  before, the order keeps the state it has; nothing errors and nothing is recorded twice.
- An order that has already moved on (Preparing, Ready) or finished is never changed.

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

The first of these, while the order is still open (Waiting, Accepted, Preparing or Ready):

- the tea maker opens it from the phone notification, or from the in-app bell;
- the tea maker opens its details on the board;
- the tea maker moves it on (Mark delivered).

A waiting order is accepted in the same step (see above). An order already accepted without a receipt (for
example by an administrator) just gets the receipt.

**Orders seen before this rule** (such as an order showing *Seen by the tea shop* but still *Waiting*) are not
changed in the database. They stay in **Incoming**; the tea shop opening them makes them Done, keeping the
original Seen time.

Only the first sighting is kept (`seenAt`, `seenBy`). Seeing it again, or by another tea maker, changes nothing
and sends nothing. A cancelled or finished order is never marked.

The employee sees the receipt on their open orders and in the order's details. Their order card is kept short:
order number, drinks, ASAP or the time, the status badge, the receipt and Cancel while allowed. The
Waiting → Delivered stage bar is only in the order's details. Orders the tea shop had already
accepted before this feature existed have no receipt, so they show nothing rather than a false "Unseen".

## Lighter tea shop board on phones

- **One tap moves a card.** Mark delivered moves the card to its new column at once; the change is saved in the background. If the server refuses (someone else moved it first),
  the card goes back and the reason is shown. The card's button is disabled until the save finishes, so a
  double tap cannot send two changes.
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
5. Kamal's card now says **Done** and *Seen by the tea shop at …* without refreshing. Switch his language to සිංහල or தமிழ்
   to check the text.
6. Close the panel. The card is already in the **Ready** column with **Mark delivered**; a card that was only shown
   on the board (not opened) is still in **Incoming**, with no buttons; tapping anywhere on it opens it.
7. Tap **Mark delivered**. The card moves to *Finished today*, and Kamal's order moves to *Recently finished*.

Automated tests: `apps/api/test/seen.api.test.ts`, the teaser and live-event cases in `push.api.test.ts` and
`realtime.api.test.ts`, and `seen-receipt.test.tsx`, `request-detail.test.tsx`, `queue-card.test.tsx` and `sw.test.ts` in the web app.
