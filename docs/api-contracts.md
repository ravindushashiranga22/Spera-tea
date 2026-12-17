# REST API contracts

Base path `/api`. JSON only. Request/response schemas are the Zod schemas exported by
`@spera-tea/shared` (named in the table); the OpenAPI 3.1 document is generated from them at runtime: `GET /api/openapi.json` (signed-in users; each operation lists its required permissions as `x-permissions-all` / `x-permissions-any`).

## Conventions

- **Auth:** session cookie `tea_sid`. Every endpoint except `POST /auth/login` and `GET /health` requires a
  valid session for an `ACTIVE` user → otherwise `401 UNAUTHENTICATED`.
- **Authorization:** the "Permission" column is checked first (`403 FORBIDDEN`); services then apply
  ownership / status rules.
- **Validation:** unknown fields are rejected. Invalid input → `400 VALIDATION_ERROR` with `details`.
- **Ids:** 24-hex ObjectId strings; malformed ids → `400`, unknown → `404 NOT_FOUND`.
- **Pagination** (all list endpoints): `?page=1&pageSize=20` (max 100), `?sort=field` / `-field`
  (whitelisted per endpoint). Response: `{ items, page, pageSize, total }` (`paginatedSchema`).
- **Dates:** ISO-8601 UTC strings.
- **State-changing requests** must carry an `Origin` header matching the configured app origin.

<a id="errors"></a>
## Error format (`errorResponseSchema`)

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human readable", "details": [ { "path": "items.0.quantity", "message": "..." } ], "requestId": "..." } }
```

| HTTP | code |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_STATUS_TRANSITION` |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `ACCOUNT_INACTIVE`, `ACCOUNT_PENDING`, `PASSWORD_CHANGE_REQUIRED` |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT` (duplicate/unique), `STALE_STATE` (status changed meanwhile), `LAST_ADMIN`, `ITEM_UNAVAILABLE`, `OPEN_REQUEST_LIMIT`, `PUSH_DISABLED` (no VAPID keys on the server), `NO_PUSH_DEVICE` (test push with no device), `NUDGE_CLOSED` (habit suggestion already ordered or dismissed) |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` (no internals exposed) |

## Endpoints

### Auth (Phase 2)
| Method | Path | Body / query | Response | Permission |
|---|---|---|---|---|
| POST | `/auth/login` | `loginSchema` | `meSchema` + sets cookie | public, rate-limited |
| POST | `/auth/logout` | – | 204, revokes the session if any, clears cookie | public, idempotent |
| GET | `/auth/me` | – | `meSchema` (user, department, roles, effective `permissions[]`, `preferredLanguage`) | session |
| PUT | `/auth/me/preferences` | `updatePreferencesSchema` (`{ preferredLanguage: "en" \| "si" \| "ta" }`) | `meSchema` | session (allowed while a password change is pending; no permission needed) |
| POST | `/auth/change-password` | `changePasswordSchema` | 204, other sessions revoked | session |
| GET | `/auth/register/options` | – | active roles with `selfRegistration` (id, name, description only) | public |
| POST | `/auth/register` | `registerSchema` | 201 `{ status: "PENDING", statusToken }` (private key, stored only as SHA-256); no cookie. Account cannot sign in (`ACCOUNT_PENDING`) until approved | public, 5 per IP per hour (successful ones count) |
| POST | `/auth/register/status` | `registrationStatusSchema` (`{ token }` in the body) | `{ status: PENDING | ACTIVE | INACTIVE }` of that one account; 404 for any unknown key | public |

### Employees (Phase 2)
| Method | Path | Body / query | Permission |
|---|---|---|---|
| GET | `/employees` | `employeeListQuerySchema` (search, departmentId, roleId, status) | `MANAGE_EMPLOYEES` |
| POST | `/employees` | `createEmployeeSchema` (`employeeId` optional: left out, the server assigns `EMP-` + 8 random characters) → returns user + one-time temporary password | `MANAGE_EMPLOYEES` (+`MANAGE_ROLES` if `roleIds` non-empty) |
| GET | `/employees/:id` | – | `MANAGE_EMPLOYEES` |
| PUT | `/employees/:id` | `updateEmployeeSchema` (profile + department) | `MANAGE_EMPLOYEES` |
| PATCH | `/employees/:id/status` | `employeeStatusSchema` | `MANAGE_EMPLOYEES` (last-admin guard) |
| PUT | `/employees/:id/roles` | `assignRolesSchema` | `MANAGE_ROLES` (grant ceiling, last-admin guard) |
| POST | `/employees/:id/reset-password` | – → one-time temporary password | `MANAGE_EMPLOYEES` |

### Roles & permissions (Phase 2)
| Method | Path | Body | Permission |
|---|---|---|---|
| GET | `/roles` | `roleListQuerySchema` (includes `userCount`) | `MANAGE_ROLES` |
| POST | `/roles` | `createRoleSchema` | `MANAGE_ROLES` (+`MANAGE_PERMISSIONS` if codes given) |
| GET | `/roles/:id` | – | `MANAGE_ROLES` |
| PUT | `/roles/:id` | `updateRoleSchema` (name, description, isActive) | `MANAGE_ROLES` |
| PUT | `/roles/:id/permissions` | `setRolePermissionsSchema` (full replacement) | `MANAGE_PERMISSIONS` |
| GET | `/roles/:id/users` | pagination | `MANAGE_ROLES` |
| DELETE | `/roles/:id` | – (only if unassigned) | `MANAGE_ROLES` |
| GET | `/permissions` | – | `MANAGE_ROLES` or `MANAGE_PERMISSIONS` |
| PATCH | `/permissions/:code` | `updatePermissionSchema` (description only) | `MANAGE_PERMISSIONS` |

> Change from the brief: `POST /api/roles/:id/permissions` → `PUT /api/roles/:id/permissions` because the
> body is the complete set (idempotent replacement).

### Departments (Phase 2)
`GET /departments` (any session – needed for forms; `?includeInactive=true` honoured only with `MANAGE_DEPARTMENTS`) · `POST /departments` · `PUT /departments/:id` ·
`PATCH /departments/:id/status` — writes need `MANAGE_DEPARTMENTS`. Schemas: `createDepartmentSchema`, `updateDepartmentSchema`.
Departments (also the `department` on employee rows) carry optional `nameI18n: {si?, ta?}`; blank translations are left out of responses.

### Tea items (Phase 3, admin screen in Phase 6)
| Method | Path | Body | Permission |
|---|---|---|---|
| GET | `/tea-items` | `?includeInactive=true` only with `MANAGE_TEA_MENU` | session |
| POST | `/tea-items` | `createTeaItemSchema` | `MANAGE_TEA_MENU` |
| PUT | `/tea-items/:id` | `updateTeaItemSchema` (`imageUrl: null` removes the picture); Sinhala/Tamil made from the English ([menu-images.md](menu-images.md)) | `MANAGE_TEA_MENU` |
| POST | `/tea-items/images` | raw PNG/JPEG/WebP body, ≤1 MB, type checked from the bytes → `{imageUrl}` | `MANAGE_TEA_MENU` |
| GET | `/menu-images/:id` | an uploaded menu picture | session |

Tea items (and the item snapshots on requests) carry optional `nameI18n` / `descriptionI18n: {si?, ta?}`; only `si` and `ta` keys are accepted.

### Tea requests (Phase 3–4)
| Method | Path | Body / query | Permission / rule |
|---|---|---|---|
| POST | `/tea-requests` | `createTeaRequestSchema` (`{items, instructions?, scheduledFor?}`) | `CREATE_TEA_REQUEST`; items active+available (`409 ITEM_UNAVAILABLE`); quantity ≤ item max (`400`); `scheduledFor` (ISO with offset, seconds dropped) must be today in the office time zone, ≥10 min ahead and inside office hours, else `400 VALIDATION_ERROR` with `details[{path:"scheduledFor", message: NOT_TODAY\|TOO_SOON\|OUTSIDE_HOURS}]`; same order for the same time within 60 s (`409 DUPLICATE_REQUEST`); open-request limit, timed orders included (`409 OPEN_REQUEST_LIMIT`) |
| GET | `/tea-requests` | `teaRequestListQuerySchema` (status[], from, to, departmentId, requestedBy, search, `scope=mine\|all`) | `scope=mine`: `VIEW_OWN_REQUESTS`; `scope=all`: `VIEW_ALL_REQUESTS` |
| GET | `/tea-requests/:id` | – | owner with `VIEW_OWN_REQUESTS`, or `VIEW_ALL_REQUESTS`; anyone else gets `404` (existence is not revealed) |
| PATCH | `/tea-requests/:id/status` | `updateTeaRequestStatusSchema` (`{status, reason?, expectedStatus}`) | `MANAGE_TEA_REQUESTS` **and** the step's permission (`ACCEPT_TEA_REQUEST` or `REJECT_TEA_REQUEST`). `status` is `ACCEPTED` or `REJECTED` only (`PREPARING`, `READY`, `DELIVERED` → `400`); Accepted ends the order. Per status machine (`409 INVALID_STATUS_TRANSITION`); `expectedStatus` mismatch or a concurrent change → `409 STALE_STATE`. Accepting sets `assignedTo` and `completedAt`. A status filter of `ACCEPTED` on the list also returns older `PREPARING`/`READY`/`DELIVERED` orders |
| POST | `/tea-requests/:id/seen` | `{open?: boolean}` (optional; ignored, kept for older pages) | `MANAGE_TEA_REQUESTS`. The tea shop opened the order: a `PENDING` order is accepted (the normal Accept: `ACCEPT_TEA_REQUEST`, history entry, `assignedTo`, `completedAt`, Seen receipt, one notification and one `teaRequest.updated`). Accepted is the end of an order. Only someone who counts as the tea shop (works the queue, does not hold `MANAGE_ROLES`) and holds `ACCEPT_TEA_REQUEST` changes anything; for anyone else, or any other status, it returns the order unchanged. Idempotent; a race with another tea maker changes nothing. → the request DTO. Unknown id → `404` ([order-seen.md](order-seen.md)) |
| PATCH | `/tea-requests/:id/cancel` | `cancelTeaRequestSchema` (`{reason?}`) | requester + `CANCEL_OWN_REQUEST` + `PENDING` (`409 INVALID_STATUS_TRANSITION` otherwise; `409 STALE_STATE` if the tea shop moved it at the same moment) |

### Notifications (Phase 5)
`GET /notifications` (`?unreadOnly=true`, pagination; own only) · `GET /notifications/unread-count` ·
`PATCH /notifications/:id/read` (own only; someone else's id → 404; idempotent) · `PATCH /notifications/read-all`
(→ `{updated}`). Any signed-in user. Item: `{id, type, requestId?, status?, title, body?, readAt, createdAt}`.

### Phone notifications (Web Push)
Any signed-in user, own devices only ([setup](push-notifications.md)).
- `GET /notifications/vapid-public-key` → `{enabled, publicKey}` (`publicKey` null when the server has no keys).
- `POST /notifications/push/subscribe` body: the browser's `PushSubscription.toJSON()` `{endpoint, expirationTime?, keys:{p256dh, auth}}`
  → `{devices}`. The endpoint must be `https` on a known push service (Google FCM, Mozilla, Apple, Microsoft WNS);
  anything else → 400. Re-subscribing the same endpoint is idempotent; a browser registered by someone else moves
  to the caller. At most 10 devices per person (oldest dropped). 409 `PUSH_DISABLED` without server keys.
- `POST /notifications/push/unsubscribe` `{endpoint}` → `{removed, devices}` (only the caller's own).
- `POST /notifications/push/test` → `{sent, removed, failed}`; 409 `NO_PUSH_DEVICE` when nothing was delivered.

Every `REQUEST_STATUS_CHANGED` notification (Accepted, Preparing, Ready, Delivered, Rejected) is also sent to the
requester's devices after the commit: payload `{title, body?, url:"/dashboard", tag:"request-<id>"}` in the
recipient's language, TTL 1 hour, urgency high for Ready/Rejected. Push services answering 404/410 get the device
deleted.

Every new request (`REQUEST_CREATED`) is pushed to each tea maker's devices (everyone the in-app "new request"
notification goes to) as a teaser with no name or drink: payload `{title:"🔔 New order arrived", body:"Tap to view
details.", url:"/tea-shop?order=<id>", tag:"new-request-<id>", requestId}` in the tea maker's language, TTL 1 hour,
urgency high. The person who ordered gets no push for their own request. The in-app notification keeps the details.

Every request DTO carries `seenAt` (ISO or `null`) and `seenBy` (`{id, fullName}`, when seen). The Socket.IO event
`teaRequest.seen` (same payload as the other request events, plus `seenAt`) goes to the requester and the tea shop
when an order is first seen ([order-seen.md](order-seen.md)).

Every request DTO carries `scheduledFor` (ISO string, or `null` for as soon as possible), and so does the
`tea-request:*` Socket.IO event. Fifteen minutes before a timed order's time, the tea makers get a `REQUEST_DUE`
notification ("Due at 09:00: request #1042") in the app, and a push teaser ("⏰ An order is due at 09:00",
`tag:"due-request-<id>"`, opens `/tea-shop?order=<id>`). See [scheduled-orders.md](scheduled-orders.md).

### Habit suggestions ("your usual drink?")
All need `CREATE_TEA_REQUEST` and touch only the caller's own data ([how it works](habit-nudges.md)).
- `GET /habits/me` → `{enabled, officeEnabled, habits:[{teaItemId, name, nameI18n?, quantity, instructions?, minuteOfDay, days, pattern: WEEKDAYS|ALL}]}`.
- `PUT /habits/preferences` `{enabled}` → same as `/habits/me`. Off also dismisses today's open suggestions.
- `GET /habits/nudges` → today's open suggestions `[{id, day, status, minuteOfDay, pattern, suggestion:{teaItemId, name, nameI18n?, quantity, instructions?}, createdAt}]`; empty when the office switched it off; a suggestion is hidden once the caller orders anything after it was sent.
- `POST /habits/nudges/:id/dismiss` → the suggestion, `status: DISMISSED`. Idempotent; 409 `NUDGE_CLOSED` if it was ordered.
- `POST /habits/nudges/:id/confirm` body: `createTeaRequestSchema` (any items, quantities and note) → 201 `{nudge, request}`.
  Runs the normal request rules (so `ITEM_UNAVAILABLE`, `OPEN_REQUEST_LIMIT` and the rest can come back, and the
  suggestion is then reopened). 409 `NUDGE_CLOSED` if already ordered or dismissed. Someone else's id → 404.

Suggestions are created by the API's own 5-minute check, not by a request. Each one is a `HABIT_NUDGE`
notification (bell, toast, and phone push with `url:"/dashboard"`, `tag:"habit-nudge"`, TTL 30 minutes).

### Socket.IO (Phase 5)
Path `/socket.io`; cookie-authenticated; server → client only. Events and payloads: see
`packages/shared/src/realtime.ts` and [architecture.md §6](architecture.md#6-real-time-phase-5).


**Direct connection (web app and API on different domains, e.g. Vercel + Render):** the web app is built with
`NEXT_PUBLIC_REALTIME_ORIGIN` = the API's address and connects there instead of its own `/socket.io` proxy.
It first calls `POST /realtime/ticket` (signed in, app Origin) → `{ticket, expiresAt}`: a single-use ticket valid
60 s, stored only as a SHA-256 and tied to the caller's session. The handshake sends it as `auth: { ticket }`;
unknown, used or expired tickets are refused with `UNAUTHENTICATED`. CORS allows only `APP_ORIGIN`, without
credentials. Signing out or session revocation drops these sockets like cookie ones.

### Reports, settings, audit (Phase 6)
All reports need `VIEW_REPORTS`, are read-only, and count requests by when they were placed
(`createdAt` in `[from, to]`, both optional ISO instants unless stated). Optional `departmentId` on each.
Types: `packages/shared/src/schemas/reports.ts`.

| Endpoint | Returns |
|---|---|
| `GET /reports/summary` | employees `{total, active}`, requests by status (`pending, inProgress, ready, delivered, rejected, cancelled`), `cupsDelivered`, `avgSecondsToAccept`, `avgSecondsToDeliver` (null when none) |
| `GET /reports/timeseries?granularity=day\|week\|month&from&to&tz` | `[{period, total, delivered, rejected, cancelled}]`, every period in the range (zeros included). `from`/`to` required; `tz` an IANA zone (default UTC); periods `YYYY-MM-DD`, ISO week `YYYY-Www`, `YYYY-MM`. At most 400 days / 270 weeks / 130 months → else 400 |
| `GET /reports/items` | per tea item (current name): `requests`, `cupsOrdered`, `cupsDelivered`; cancelled and rejected requests excluded |
| `GET /reports/employees?limit` (1–100, default 20) | `{employees: [...top by requests], departments: [...]}` |
| `GET /reports/tea-makers` | per person: `accepted`, `rejected`, `delivered` (whoever took that step), `avgSecondsToReady` (accept → ready, credited to the accepter) |

`GET /settings` — any signed-in user (no secrets) → `{maxOpenRequestsPerUser, notificationSoundDefault,
requestCutoffMessage?, habitNudgesEnabled, officeTimeZone, officeWeekdaysOnly, officeStartHour, officeEndHour, updatedAt}`.
`officeTimeZone` must be a known IANA zone and `officeEndHour` (1–24) later than `officeStartHour` (0–23), else 400. `PUT /settings` — `MANAGE_SYSTEM_SETTINGS`; partial; an empty
`requestCutoffMessage` clears it; audited as `SETTINGS_UPDATED` with field-level changes.
`GET /audit-logs?action&actorId&targetType&from&to&page&pageSize` — `VIEW_AUDIT_LOGS`; newest first; items
`{id, action, actor{id, fullName}|null, targetType?, targetId?, changes?, ip?, createdAt}`.
`GET /audit-logs/actions` — distinct action names (for filters).

### Rate limits (Phase 7)
Every `/api` route: `API_RATE_LIMIT_PER_MINUTE` (default 300) per signed-in session, per IP when signed out;
`/health` exempt. Sign-in: 20 failures per IP and 5 per account per 15 min; password change: 10 per IP per 15 min.
Over the limit → `429 RATE_LIMITED` with `RateLimit` / `RateLimit-Policy` headers.
Socket.IO: at most 10 connections per user; more are refused with `TOO_MANY_CONNECTIONS`.

### Health
`GET /health` → `{status:"ok", db:"up"|"down"}` (no auth, no internals).
