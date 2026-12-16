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
3. **The tea maker taps it.** The app opens at `/tea-shop?order=<id>`. The order is marked seen straight away and
   shown in a **view-only panel**: who ordered it (name, department, employee ID), the drinks, the instructions,
   ASAP or the delivery time, the seen receipt and the history. The panel has no Accept or Reject, so a tap on a
   busy phone cannot change the order by accident. Closing it returns to the board, where the order's card keeps
   its buttons; the address goes back to `/tea-shop`.
4. **Kamal's card changes to *Seen by the tea shop at 13:12*** at once, without a reload. The time is in his
   language.

## What counts as "seen"

The first of these, while the order is still open (Waiting, Accepted, Preparing or Ready):

- the tea maker opens it from the phone notification, or from the in-app bell;
- the tea maker opens its details on the board;
- its card is on screen on the tea shop board for about a second while the page is in front (a phone in a
  pocket or a background tab does not count);
- the tea maker accepts, rejects or moves it on.

Only the first sighting is kept (`seenAt`, `seenBy`). Seeing it again, or by another tea maker, changes nothing
and sends nothing. A cancelled or finished order is never marked.

The employee sees the receipt on their open orders and in the order's details. Their order card is kept short:
order number, drinks, ASAP or the time, the status badge, the receipt and Cancel while allowed. The
Waiting → Delivered stage bar is only in the order's details. Orders the tea shop had already
accepted before this feature existed have no receipt, so they show nothing rather than a false "Unseen".

## Lighter tea shop board on phones

- **One tap moves a card.** Accept, Start preparing, Mark ready and Mark delivered move the card to its new
  column at once; the change is saved in the background. If the server refuses (someone else moved it first),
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
| Seen on screen, one-tap moves | `apps/web/src/components/tea/queue-card.tsx`, `tea-shop-board.tsx` |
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
4. Tap it. The order opens in a panel with its details and no Accept or Reject buttons.
5. Kamal's card now says *Seen by the tea shop at …* without refreshing. Switch his language to සිංහල or தமிழ்
   to check the text.
6. Close the panel. On the board, tap **Accept** on that card: it jumps to *In progress* straight away.

Automated tests: `apps/api/test/seen.api.test.ts`, the teaser and live-event cases in `push.api.test.ts` and
`realtime.api.test.ts`, and `seen-receipt.test.tsx`, `request-detail.test.tsx`, `queue-card.test.tsx` and `sw.test.ts` in the web app.
