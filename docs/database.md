# MongoDB design

ODM: **Mongoose 9**. All collections use `timestamps` (`createdAt`, `updatedAt`) unless noted.
Field-level rules are implemented in `apps/api/src/models/*` and tested in `apps/api/test/models.test.ts`.
API-level validation (Zod) lives in `packages/shared` and is stricter than the model where needed.

## Relationships

```
departments 1───* users *───* roles *───* permissions (by code)
                   │ 1
                   │ requestedBy / assignedTo
                   * 
              teaRequests *───* teaItems   (items[].teaItemId + name snapshot)
                   │ 1
                   * notifications (requestId)          users 1───* notifications (recipientId)
users 1───* sessions          users 1───* auditLogs (actorId)
```

## Collections

### `users`
| Field | Type | Rules |
|---|---|---|
| `employeeId` | string | required, trimmed, 1–32, **unique**; assigned by the server when not given (`EMP-…` for admin-created accounts, `SU-…` for sign-ups); editable under Edit details |
| `fullName` | string | required, 1–120 |
| `email` | string | required, lowercased, trimmed, email format, **unique** |
| `passwordHash` | string | required, `select: false`, never serialized |
| `departmentId` | ObjectId → departments | required |
| `roleIds` | ObjectId[] → roles | 0–20, no duplicates |
| `status` | `ACTIVE` \| `INACTIVE` | default `ACTIVE` |
| `mustChangePassword` | bool | default `true` |
| `phone`, `jobTitle` | string | optional profile fields |
| `lastLoginAt` | Date | optional |
| `authVersion` | int | incremented on role/status/password change (socket + cache invalidation) |
| `preferredLanguage` | `en` \| `si` \| `ta` | default `en`; interface and notification language (see [i18n.md](i18n.md)) |
| `habitNudgesOptOut` | bool | default `false`; missing on older documents means not opted out ([habit-nudges.md](habit-nudges.md)) |

Indexes: `{email:1}` unique · `{employeeId:1}` unique · `{departmentId:1}` · `{roleIds:1}` ·
`{status:1, fullName:1}` (admin list) · text-free search via anchored, escaped regex on `fullName`/`email`/`employeeId`.

### `roles`
`name` (1–60, unique, case-insensitive via collation `{locale:'en', strength:2}`), `description` (≤300),
`permissionCodes` (string[], each must exist in the catalog, no duplicates), `isActive` (default true),
`isSystem` (seed flag, display only). Index: `{name:1}` unique + collation · `{permissionCodes:1}`.

### `permissions`
`code` (unique, `^[A-Z][A-Z0-9_]{2,63}$`), `group`, `description`. Synced from the code catalog by the seed.
Admins may edit `description` only.

### `departments`
`name` (1–80, unique, case-insensitive; English), `nameI18n` (optional `{si?, ta?}`, same limit), `description`, `isActive`.

### `teaItems`
`name` (1–60, unique, case-insensitive; English), `nameI18n` / `descriptionI18n` (optional `{si?, ta?}`,
same limits; made automatically from the English, blank falls back to English), `description` (≤300),
`imageUrl` (optional, http(s) or `/` path; uploads are `/api/menu-images/<id>`),
`isActive` (shown on menu at all), `isAvailable` (temporarily out of stock),
`maxQuantityPerRequest` (int 1–20, default 5), `sortOrder` (int).
Index: `{isActive:1, isAvailable:1, sortOrder:1}`.

### `menuImages`
Uploaded menu pictures ([menu-images.md](menu-images.md)): `data` (bytes, ≤1 MB), `contentType`
(`image/png` / `image/jpeg` / `image/webp`, read from the bytes), `size`, `createdBy`, `createdAt`.
Deleted when no menu item uses it any more.

### `teaRequests`
| Field | Type | Rules |
|---|---|---|
| `requestNo` | int | **unique**, from `counters` (`_id:"teaRequest"`, atomic `$inc`) – human-friendly "#1042" |
| `requestedBy` | ObjectId → users | required |
| `requester` | `{fullName, employeeId, departmentId, departmentName}` | snapshot at creation; keeps history and reports correct after renames |
| `items` | `[{teaItemId, name, quantity}]` | 1–5 lines, `quantity` int 1–20, no duplicate `teaItemId` |
| `instructions` | string | ≤300, trimmed |
| `scheduledFor` | Date \| null | preferred delivery time; `null` = as soon as possible. Today, office hours, ≥10 min ahead ([scheduled-orders.md](scheduled-orders.md)) |
| `dueReminderSentAt` | Date \| null | when the tea shop's "due soon" reminder went out (set at once if ordered inside the 15-minute window) |
| `seenAt` | Date \| null | when a tea maker first saw the order; missing/`null` = unseen ([order-seen.md](order-seen.md)) |
| `seenBy` | ObjectId → users \| null | who saw it first |
| `status` | enum (below) | default `PENDING` |
| `assignedTo` | ObjectId → users | set on `ACCEPTED` |
| `reason` | string | ≤300; required for `REJECTED`; optional for `CANCELLED` |
| `statusHistory` | `[{from, to, by, at, reason}]` | append-only, ≤ 20 entries (ADR-005) |
| `completedAt` | Date | set on terminal status (report helper) |

Indexes: `{requestNo:1}` unique · `{requestedBy:1, createdAt:-1}` (my history) ·
`{status:1, createdAt:1}` (tea queue, oldest first) · `{assignedTo:1, status:1}` ·
`{"requester.departmentId":1, createdAt:-1}` (admin filter) · `{createdAt:-1}` (reports, ranges) ·
`due_reminders`: `{scheduledFor:1}`, partial on `{scheduledFor:{$type:"date"}, dueReminderSentAt:null}` (the reminder
check reads only timed orders still waiting for their reminder).

Optimistic concurrency: Mongoose `optimisticConcurrency: true` (`__v`). Status transitions are additionally
written as `findOneAndUpdate({_id, status: from}, …)` so two tea makers cannot both accept the same request.

### `notifications`
`recipientId` → users, `type` (e.g. `REQUEST_STATUS_CHANGED`, `REQUEST_CREATED`), `requestId` → teaRequests
(optional), `status` (optional: the request status it reports), `title` (≤120), `body` (≤300), `readAt` (Date|null).
`title` and `body` are written once, in the recipient's `preferredLanguage` at the time the notification is created.
Indexes: `{recipientId:1, readAt:1, createdAt:-1}` · TTL `{createdAt:1}` expireAfterSeconds 90 days.

### `habitNudges`
One "your usual drink?" suggestion for one person on one office-local day ([habit-nudges.md](habit-nudges.md)).
`userId` → users, `day` (`YYYY-MM-DD` in the office time zone), `habitKey` (`<teaItemId>@<minuteOfDay>`),
`minuteOfDay` (0–1439), `pattern` (`WEEKDAYS` | `ALL`), `suggestion` (`teaItemId`, `name`, `nameI18n?`, `quantity`,
`instructions?`, a snapshot), `status` (`SENT` | `ORDERED` | `DISMISSED`), `requestId` → teaRequests (when ordered),
`closedAt`. Indexes: `{userId:1, day:1, habitKey:1}` **unique** (one suggestion per habit per day, even with two
servers) · TTL `{createdAt:1}` expireAfterSeconds 35 days.

### `realtime_tickets`
Single-use tickets for opening the live connection directly to the API (web app on another domain).
`ticketHash` (SHA-256 of the ticket), `tokenHash` (the session it stands for), `expiresAt` (60 s). Deleted when
used. Indexes: `{ticketHash:1}` unique · TTL `{expiresAt:1}` expireAfterSeconds 0.

### `push_subscriptions`
One browser or phone that receives Web Push for a user ([push-notifications.md](push-notifications.md)).
`userId` → users, `endpoint` (≤1000, the push service URL for that browser), `keys.p256dh`, `keys.auth` (the
browser's encryption keys), `userAgent` (≤300), `lastSuccessAt` (Date|null), timestamps. At most 10 per user.
Removed when the push service reports it gone (404/410), when the person turns it off or signs out in that
browser, and when the account is deactivated. Indexes: `{endpoint:1}` unique · `{userId:1, createdAt:-1}`.

### `auditLogs` (no `updatedAt`; append-only)
`actorId` → users (null for system), `action` (e.g. `USER_CREATED`, `ROLE_PERMISSIONS_CHANGED`,
`LOGIN_FAILED`), `targetType`, `targetId`, `changes` (`{field:{from,to}}`, secrets never included),
`ip`, `userAgent`. Indexes: `{createdAt:-1}` · `{actorId:1, createdAt:-1}` · `{targetType:1, targetId:1, createdAt:-1}`.
Retention: kept indefinitely (no TTL). Archiving or deleting old entries needs the product owner's decision; nothing removes them automatically. A year of office activity is a few MB.

### `sessions`
`tokenHash` (sha256 hex, **unique**), `userId`, `expiresAt` (TTL index, `expireAfterSeconds: 0`),
`lastSeenAt`, `ip`, `userAgent`. Index `{userId:1}` for "log out everywhere".

### `settings` (single document `_id: "global"`)
`maxOpenRequestsPerUser` (1–10, default 2), `notificationSoundDefault` (bool, default true),
`requestCutoffMessage` (≤200, optional), and for habit suggestions `habitNudgesEnabled` (default true),
`officeTimeZone` (IANA name, default `Asia/Colombo`), `officeWeekdaysOnly` (default true), `officeStartHour`
(default 7), `officeEndHour` (default 18). A field missing from an older document reads as its default (no data
migration). Validated by the same Zod schema as the API.

### `counters`
`{_id: string, seq: number}` – atomic sequence generator (`teaRequest`), and guard documents bumped inside
transactions to serialise check-then-write rules: `rbac-guard` (last-admin rule) and
`request-guard:<userId>` (open-request limit and duplicate check per employee).

### `migrations`
`{_id: "<id>", appliedAt}` – applied schema-evolution scripts.

## Request status machine

| From | To | Required permission | Extra rule |
|---|---|---|---|
| PENDING | ACCEPTED | `ACCEPT_TEA_REQUEST` | sets `assignedTo` |
| PENDING | REJECTED | `REJECT_TEA_REQUEST` | `reason` required |
| PENDING | CANCELLED | `CANCEL_OWN_REQUEST` | actor must be the requester |

Accepted is the end of an order ([order-seen.md](order-seen.md#opening-an-order-accepts-it-and-accepted-is-the-end)):
`ACCEPTED`, `REJECTED` and `CANCELLED` are terminal, and accepting sets `completedAt`. `PREPARING`, `READY` and
`DELIVERED` remain valid stored values for older orders but can no longer be reached; they are shown and filtered
as Accepted and counted as served in reports. Defined once in `packages/shared/src/status.ts`.

## Transactions

Used where several documents must change together and a replica set is available (Atlas, local compose,
tests): create request (counter + request + notifications + audit), status change (request +
notification), role/user changes guarded by the last-admin rule (write + guard query + audit).

## Schema evolution

- `autoIndex` is **on in development/test, off in production**. Production indexes are created by
  `npm run db:migrate -w apps/api`, which runs `syncIndexes()` for every model and then applies pending
  scripts from `src/db/migrations/` in order, recording each in `migrations`.
- Migrations are additive and idempotent; destructive changes need explicit approval and a backup.
- `2026-12-17-accept-seen-waiting-orders` (approved 2026-12-17): orders still `PENDING` with `seenAt`/`seenBy`
  set become `ACCEPTED`, with a history entry by `seenBy` at `seenAt`. Idempotent; deletes nothing.

## Reports (Phase 6)

Aggregation pipelines over `teaRequests` using `{createdAt}` / `{status, createdAt}` indexes:
daily/weekly/monthly counts by status, top items (`$unwind: "$items"`, `$sum: quantity`),
per-employee and per-department counts, tea-maker performance (accept→deliver duration from `statusHistory`).

## Database accounts (least privilege)

In production the API never creates collections or indexes (`autoIndex` and `autoCreate` are off); migrations do.
Use two MongoDB users, each limited to the application database (name from `MONGODB_DB_NAME`):

| User | Roles | Used by |
|---|---|---|
| application | `readWrite` on the application database only | the API (`MONGODB_URI` of the running service) |
| migrations | `readWrite` + `dbAdmin` on the application database only | `npm run db:migrate`, `db:seed`, `admin:create`, run at deploy time |

Neither needs cluster-wide or `admin`-database roles. Example (mongosh, as a database administrator; choose a
long random password and keep it in the secrets manager, never in the repository):

```js
use spera_tea
db.createUser({ user: "spera_app", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "spera_tea" }] })
db.createUser({ user: "spera_migrate", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "spera_tea" }, { role: "dbAdmin", db: "spera_tea" }] })
```

Production also requires TLS (`mongodb+srv://` or `tls=true`; the API refuses to start otherwise) and network
access limited to the API hosts (firewall or Atlas IP access list). Atlas set-up: [deployment.md](deployment.md), section 2.
