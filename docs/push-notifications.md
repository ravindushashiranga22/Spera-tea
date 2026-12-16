# Phone notifications (Web Push)

People can get an alert on their phone (or computer) whenever their tea order changes: **Accepted, Preparing,
Ready, Delivered or Rejected**, even when the app is closed. It uses the standard Web Push protocol, so it
costs nothing: no paid service, no app store, no third-party account. The in-app bell, live toast and sound work
as before, whether or not push is on.

## How it works

```
Tea maker changes a status ──► API saves change + in-app notification (one transaction)
                                 │ after commit
                                 ├─► Socket.IO ──► open app: bell, toast, sound   (unchanged)
                                 └─► web-push ──► Google / Apple / Mozilla / Microsoft push service ──► phone
                                                   (message encrypted to that phone; the service cannot read it)
```

- **Installable app**: `apps/web/src/app/manifest.ts` (served at `/manifest.webmanifest`, `display: standalone`)
  with icons in `apps/web/public/icons/`. The icons are simple placeholders: replace the PNG files with your
  branding, keeping the same names and sizes.
- **Service worker**: `apps/web/public/sw.js`. It shows each pushed message (icon, vibration, one notification per
  order that updates in place) and opens or focuses the app when tapped. It caches nothing.
- **Settings card**: "Phone notifications" on the employee dashboard and on the tea shop page (`components/push-settings.tsx`): a switch
  for this device, a "Send a test" button, and the iPhone instructions when needed. Signing out turns push off for
  that browser, so a shared phone does not keep getting the previous person's updates.
- **API**: `apps/api/src/services/push.ts`. `sendOrderStatusNotification(userId, order)` sends to all of a
  person's devices at once (`Promise.allSettled`). Devices the push service reports as gone (HTTP 404/410) are
  deleted. Failures are logged and never affect the status change. Endpoints are listed in
  [api-contracts.md](api-contracts.md#phone-notifications-web-push), the collection in
  [database.md](database.md#push_subscriptions).
- **New requests for the tea shop**: every new request is pushed to the tea makers' devices as a teaser, "🔔 New
  order arrived · Tap to view details", with no name and no drink. The tap opens that order on the board and marks
  it seen ([order-seen.md](order-seen.md)); it expires after an hour. The tea shop page has its own "Phone
  notifications" card to turn it on.
- **Orders coming due**: 15 minutes before a timed order's delivery time the tea makers get "⏰ An order is due at
  09:00", opening that order ([scheduled-orders.md](scheduled-orders.md)).
- **Habit suggestions**: "Your usual drink?" reminders ([habit-nudges.md](habit-nudges.md)) are pushed too, with a ☕,
  opening the dashboard; they expire after 30 minutes.
- **Language**: messages use the same text as the in-app notification, in each person's language (English,
  Sinhala, Tamil), with a status icon: ✅ accepted, 🫖 preparing, ☕ ready, 🙌 delivered, ❌ rejected.

## Requirements

| | |
|---|---|
| HTTPS | Browsers only allow push on `https://` (or `http://localhost` on the same computer). The production setup in [deployment.md](deployment.md) already uses HTTPS. The certificate must be one the phones trust: a public domain with Let's Encrypt works everywhere. With an intranet-only name and your own CA, every phone needs that CA installed first, which is hard on iPhones. |
| Outbound internet from the API server | to `fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com` (HTTPS, port 443). Nothing needs to reach the server from outside. |
| Android | Chrome, Edge, Samsung Internet, Firefox, Opera or Brave. Works in a normal browser tab; installing to the home screen is optional. |
| iPhone / iPad | iOS / iPadOS **16.4 or later**, and the app must be added to the home screen and opened from there (Apple's rule). The card shows: *On iPhone: tap Share → Add to Home Screen first…* |
| Computers | Chrome, Edge, Firefox, Safari (macOS 13+). |

## Setup

### 1. Generate the VAPID keys (once per environment)

VAPID keys identify your server to the push services. Generate a pair on any machine with the repository:

```powershell
npm run push:keys -w @spera-tea/api
```

It prints three lines: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`.

- Set `VAPID_SUBJECT` to a contact address push services can use about your app: `mailto:it@your-company.com` or
  an `https://` URL.
- **Keep `VAPID_PRIVATE_KEY` secret**, like the password pepper: store it in your password manager, never
  commit it.
- Use a different pair for development and production.
- Changing the keys later makes every saved device stop working: people then turn the switch on again.

### 2. Configure the API

| Variable | Example | Notes |
|---|---|---|
| `VAPID_PUBLIC_KEY` | `BNc…` (87 characters) | Public; the web app fetches it from the API. |
| `VAPID_PRIVATE_KEY` | `x3…` (43 characters) | Secret. |
| `VAPID_SUBJECT` | `mailto:it@example.com` | `mailto:` address or `https://` URL. |

All three or none. With none, phone notifications are off and the card is hidden. With only some set, the API
refuses to start and names the missing variable (it never prints the values).

- **Development**: add the three lines to `apps/api/.env` (git-ignored) and restart the API.
- **Production**: add them to `deploy/.env` (already passed to the API container by `deploy/compose.yaml`), then
  `docker compose -f deploy/compose.yaml up -d api`.

The API log says `web push enabled` or `web push disabled (no VAPID keys)` at startup.

### 3. Database

Nothing to run: the new `push_subscriptions` collection and its indexes are created by the usual migrate step
(`npm run db:migrate`, or the `migrate-cli` tools container in production). No existing data changes.

## Testing on a phone

Phones need HTTPS, so `http://<your-PC's-IP>:3000` will not work. Either:

- **Use the deployed server** (recommended): open `https://<your-domain>` on the phone; or
- **Development tunnel** (free, temporary): run `cloudflared tunnel --url http://localhost:3000` (Cloudflare's
  free quick tunnel, no account needed), set `APP_ORIGIN` in `apps/api/.env` to the `https://….trycloudflare.com`
  address it prints, restart the API, and open that address on the phone. Stop the tunnel when done: while it
  runs, your development app is reachable from the internet.

Then:

**Android (Chrome)**
1. Sign in, open **My tea** (dashboard), scroll to **Phone notifications**.
2. Turn on **Enable phone push notifications** and tap **Allow** in Chrome's prompt.
3. Tap **Send a test**: a notification appears within seconds, even with the screen locked.
4. Place an order. From another account (tea maker), accept it and mark it ready: each step arrives on the phone,
   replacing the previous one for that order. Tap it to open the app.

**iPhone (iOS 16.4+)**
1. Open the site in **Safari**, tap **Share → Add to Home Screen**, then open **Spera Tea** from the home screen.
2. Sign in, go to **Phone notifications**, turn the switch on and tap **Allow**.
3. **Send a test**, then try a real order as above.

If nothing arrives:
- The switch shows a red "blocked" message: notifications were denied for the site. Allow them in the browser's
  site settings (Android) or *Settings → Notifications → Spera Tea* (iPhone), then turn the switch on again.
- Phone in battery saver / Do Not Disturb, or the browser's notifications turned off in the phone's settings.
- The API log has `push delivery failed` with the push service's host and HTTP status (endpoints and keys are never
  logged). 403 usually means the VAPID keys changed: turn the switch off and on again.

## Security notes

- The API sends only to the push services listed above, over HTTPS with no port or credentials in the address;
  any other subscription address is rejected (400). So a crafted subscription cannot make the server call
  internal addresses.
- Each message is encrypted for the receiving browser (RFC 8291, `aes128gcm`) and signed with the VAPID key
  (RFC 8292). Push services see only the encrypted bytes.
- Every route works only on the caller's own devices; changes need the session cookie and the app's `Origin`,
  like the rest of the API.
- A deactivated account loses all its devices, and nothing is sent to an inactive account.
- Messages contain the order number, item names and the tea maker's name, nothing else.

## What was verified

- API tests (`apps/api/test/push.api.test.ts`, 32 tests) cover the endpoints, address checks, key validation,
  per-user ownership, the 10-device limit, delivery on every status in the person's language, removal on 404/410,
  failures not affecting the status change, deactivation, and the test button. `test/env.test.ts` covers the
  settings.
- `apps/web/src/sw.test.ts` runs the service worker against simulated push and tap events.
- The real `web-push` library was run against a local stand-in push service: the message decrypted correctly with
  the browser keys and the VAPID signature verified.
- **Not yet verified on a real phone**: the in-app browser used during development blocks notifications and
  service workers. Follow "Testing on a phone" above on an Android phone and an iPhone before relying on it.
