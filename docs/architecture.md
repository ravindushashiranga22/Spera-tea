# Architecture

Status: **Phase 1 baseline, Phase 2 implemented** (password storage: [ADR-007](adr/ADR-007-post-quantum-password-hashing.md)). Changes require a new ADR in [`docs/adr/`](adr).

## 1. System overview

```
                ┌──────────────────────────── same origin (reverse proxy) ───────────────────────────┐
 Browser ──────▶│  /            → apps/web  (Next.js, App Router, TS, Tailwind, shadcn/ui)            │
  (cookie)      │  /api/*       → apps/api  (Express, TS, Mongoose)                                   │
                │  /socket.io/* → apps/api  (Socket.IO, same Node process)                            │
                └──────────────────────────────────────────────┬──────────────────────────────────────┘
                                                               ▼
                                                MongoDB (Atlas in prod; single-node replica set locally)
```

- **REST is the source of truth.** Every state change goes through a REST endpoint, is committed to
  MongoDB, and only then is broadcast over Socket.IO. Clients treat socket events as "something changed"
  hints and re-read through REST (or patch their cache) — they never depend on events alone.
- **Same origin** for web and API (via reverse proxy in prod, Next.js rewrites in dev) so the session
  cookie is first-party, `SameSite=Lax` works and no credentialed cross-origin CORS is needed.

## 2. Repository layout (npm workspaces)

```
spera-tea/
├─ apps/
│  ├─ api/            Express + Mongoose + Socket.IO          (sessions, RBAC, admin endpoints, OpenAPI)
│  └─ web/            Next.js                                  (sign-in, password change, admin pages)
├─ packages/
│  └─ shared/         Zod schemas, DTO types, permission catalog, status machine – used by api AND web
├─ e2e/               Playwright                               (Phase 7)
├─ legacy-cra/        Original CRA app, untouched; removed when web reaches parity (end of Phase 4)
├─ docs/              Architecture, database, RBAC, API contracts, ADRs
├─ docker-compose.yml MongoDB replica set for local dev/test
├─ deploy/            Production stack: Compose, Caddyfile, deploy/backup/restore/smoke-test scripts (Phase 8)
└─ .github/workflows/ CI
```

## 3. Backend layering (`apps/api`)

```
routes/        HTTP wiring only: path, middleware chain (auth → requirePermission → validate) → controller
controllers/   Translate HTTP ⇄ service calls. No business rules, no Mongoose.
services/      Business rules (status machine, ownership, last-admin guard, notifications, audit).
               Transactions start here.
models/        Mongoose schemas, indexes, document-level validation.
realtime/      Socket.IO server, handshake auth, room membership, emit helpers.
middleware/    auth, permissions, validation, rate limit, error handler, request id.
config/        Zod-validated environment; fails fast at start-up.
db/            Connection lifecycle, migrations runner.
seed/          Idempotent reference-data seeding.
```

Rules:
- Request bodies, params and queries are validated with the **same Zod schemas** the web app uses
  (`@spera-tea/shared`). Unknown keys are rejected (`.strict()`).
- One error format everywhere (see [api-contracts.md](api-contracts.md#errors)); stack traces never
  leave the server.
- Identity and permissions come only from the server-side session — never from the request body.

## 4. Authentication (ADR-003)

- Opaque 256-bit random session id in cookie `tea_sid`: `HttpOnly; Secure (prod); SameSite=Lax; Path=/`.
- Only `sha256(sessionId)` is stored, in `sessions` (TTL index on `expiresAt`). Idle timeout + absolute
  lifetime. Logout, deactivation and password reset delete the user's sessions → immediate revocation.
- Passwords: **Argon2id** (`argon2` package), parameters per OWASP guidance, recorded in config.
- Login: generic error message, per-IP + per-account rate limiting, `lastLoginAt` update, audit entry.
- CSRF: `SameSite=Lax` cookie **plus** a strict `Origin` check on every state-changing request.
- Admin-created accounts only (no self-registration). New / reset accounts get `mustChangePassword`.

## 5. Authorization (ADR-004)

See [rbac.md](rbac.md). Summary: permissions are a code-seeded catalog; roles are fully dynamic MongoDB
documents; every route declares `requirePermission(...)`; services add ownership / assignment checks.
No code path compares role names.

## 6. Real-time (Phase 5)

Implemented in Phase 5: `apps/api/src/realtime/` (server), `apps/web/src/lib/realtime.tsx` (client),
contract in `packages/shared/src/realtime.ts`.

- Socket.IO on the API process at `/socket.io`. The web app proxies it (Next rewrite `/socket.io` →
  API, long-polling and WebSocket upgrade), so the browser stays same-origin. Production: the reverse
  proxy routes `/socket.io/*` to the API (Phase 8: Caddy, see [deployment.md](deployment.md)).
- Handshake: the HttpOnly session cookie is validated exactly like REST (session, active account, active
  roles). Refused with `connect_error` `UNAUTHENTICATED` or `PASSWORD_CHANGE_REQUIRED`. A request whose
  `Origin` is present and is not `APP_ORIGIN` is refused (403) – cross-site WebSocket hijacking defence.
- Rooms: `user:<userId>` (always), `queue:tea` (only while the user holds `MANAGE_TEA_REQUESTS`).
  Decided by the server; no client event handlers exist, so clients cannot join rooms or change state.
- Events (server → client): `teaRequest.created`, `teaRequest.updated`, `teaRequest.seen`
  ([order-seen.md](order-seen.md)) → `queue:tea` and the requester; `notification.created` → the recipient only.
  Request events carry only `eventId, at, requestId, requestNo, status, version, scheduledFor, seenAt` (no names or
  items): clients re-read through REST,
  which enforces permissions. `version` = number of status-history entries. Clients drop repeated
  `eventId`s.
- Emitted only after the transaction commits. Notifications are written in the same transaction as the
  change they describe (new request → every active user holding `MANAGE_TEA_REQUESTS`; status change by
  someone else → the requester).
- Access changes: sign-out disconnects that session's sockets; deactivation, password change/reset and
  employee role changes re-check that user's sockets; role edits re-check all sockets (disconnect if the
  session is gone, join/leave `queue:tea` by current permissions). A 60 s sweep re-checks every socket
  as a safety net.
- Reconnection: the client reconnects automatically after network errors; after a server refusal or
  server disconnect it re-checks `/auth/me` (signed out → login page) and retries after 5 s. On every
  (re)connect lists and the unread count are re-read, so nothing missed while offline is lost. While
  disconnected, lists fall back to refreshing every 30 s and the header shows "Reconnecting…".
- Multi-instance: Redis adapter deferred until more than one API instance is deployed.

## 7. Frontend (Phase 2+)

- Next.js App Router, TypeScript strict, Tailwind, shadcn/ui, React Hook Form + Zod (shared schemas).
- Route groups: `(auth)`, `(employee)`, `(tea-maker)`, `(admin)`. Navigation is built from the
  permission list returned by `GET /api/auth/me` (convenience only — the API enforces everything).
- Server data: TanStack Query is **proposed** (socket events invalidate queries). Pending confirmation;
  fallback is a small fetch wrapper + manual refetch.

## 8. Environments

| | Database | Config source |
|---|---|---|
| development | local replica set (`docker compose`) or Atlas dev cluster | `apps/api/.env` (git-ignored) |
| test | in-memory replica set (`mongodb-memory-server`) | test setup |
| production | MongoDB Atlas, least-privilege user, IP access list, TLS | platform secrets |

`apps/api/.env.example` documents every variable; real `.env` files are git-ignored.

## 9. Versions (pinned at Phase 1, 2026-12-10)

Node 24 LTS · TypeScript 6.0 (7.x not yet supported by typescript-eslint) · Mongoose 9 ·
Zod 4 · Vitest 5 · mongodb-memory-server 12. Express 5, Socket.IO 4, Next.js 16 are added in the
phases that use them.

## 10. Assumptions (open questions from Phase 0, defaults applied)

| # | Question | Default taken | Where it lives |
|---|---|---|---|
| A1 | Old backend / live DB exists? | No – greenfield database, no migration of legacy data | — |
| A2 | Self-registration | Removed; admins create accounts | auth |
| A3 | When can an employee cancel? | Only while `PENDING` | status machine |
| A4 | Items per request | 1–5 lines, each with a quantity | `teaRequests.items` |
| A5 | Duplicate requests | Max open requests per employee = `settings.maxOpenRequestsPerUser` (default 2); the same items and quantities submitted again within 60 s while the first is still pending → `409 DUPLICATE_REQUEST` | settings, `teaRequests` service |
| A6 | Can admins / tea makers order? | Only if one of their roles grants `CREATE_TEA_REQUEST`. Seed: tea makers no; the Admin role holds every permission, so admins can (corrected in Phase 3) | seed roles |
| A7 | TanStack Query | Proposed, not yet confirmed | web |
| A8 | Status history | Embedded in `teaRequests` (ADR-005) | database |

| A9 | Live updates | Socket.IO since Phase 5 (section 6); 30 s refresh only while disconnected. The Phase 4 interval polling was removed | web |
| A12 | Notification sound | A short chime (Web Audio, no audio file) for "new request" (tea makers) and "your tea is ready" (employees). On by default; each user can turn it off per browser from the bell menu. Each browser's own choice wins; otherwise the admin setting `notificationSoundDefault` applies (Phase 6) | web |
| A13 | Reports | Requests are counted on the day they were placed, grouped in the viewer's browser time zone. Tea-maker figures credit each step to whoever took it; preparation time (accept → ready) to whoever accepted. Permissions cannot be created from the UI: they are capabilities the server code enforces (ADR-004); roles and their permission assignments are fully dynamic | api, web |
| A14 | Admin navigation | "All requests" (monitoring) shows for users with `VIEW_ALL_REQUESTS` **and** `VIEW_REPORTS`, so tea makers keep only their own Request history page. Navigation is convenience only; the API enforces every permission | web |
| A11 | Several tea makers at once | Supported: whoever accepts is recorded as `assignedTo`; any tea maker may take the next step (take-over), and the history records who did each step. Simultaneous clicks: one wins, the other gets `409 STALE_STATE` | `teaRequests` service |
| A10 | Tea menu management UI | Admin screen `/admin/menu` (Phase 6): add, edit, show/hide, in stock/out of stock, max per order, position. Picture = drag-and-drop upload stored in MongoDB, or a built-in `public/images/menu` path; Sinhala/Tamil made automatically ([menu-images.md](menu-images.md)) | web |

Any of these can be changed by answering differently; A3–A6 are data/config and need no code change
except A3/A4.
