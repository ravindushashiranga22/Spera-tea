# Spera Tea – Office Tea Management System

Internal app where employees order tea, tea makers run the queue in real time, and administrators manage
employees, dynamic roles/permissions, departments and the menu.

**Status:** All phases (0–8) complete and approved. Production deployment: [docs/deployment.md](docs/deployment.md).

## Repository

| Path | What |
|---|---|
| `apps/api` | Express + Mongoose API: sessions, RBAC, admin endpoints, OpenAPI at `/api/openapi.json` and Socket.IO at `/socket.io` |
| `apps/web` | Next.js web app: sign-in, password change, admin pages; proxies `/api/*` to the API |
| `packages/shared` | Zod schemas, permission catalog, request status machine – shared by api and web |
| `legacy-cra/` | Original CRA frontend, unchanged, read-only (ADR-002) |
| `docs/` | [Architecture](docs/architecture.md) · [Database](docs/database.md) · [RBAC](docs/rbac.md) · [API contracts](docs/api-contracts.md) · [Languages](docs/i18n.md) · [Mobile audit](docs/mobile-audit.md) · [Phone notifications](docs/push-notifications.md) · [Usual-drink suggestions](docs/habit-nudges.md) · [Delivery times](docs/scheduled-orders.md) · [New-order teaser and Seen receipts](docs/order-seen.md) · [Theme](docs/theme.md) · [Vercel + Render](docs/deploy-vercel-render.md) · [ADRs](docs/adr) · [Phase 0 audit](docs/PHASE-0-AUDIT.md) |

## Requirements

Node.js 24 (`.nvmrc`), npm 11. For a local database: Docker, a MongoDB Atlas dev cluster, or the
throwaway in-memory database (`npm run db:memory`, no Docker needed).

## Getting started

```powershell
npm install
npm test              # builds shared, runs all unit + database tests (in-memory MongoDB replica set)
```

The first `npm test` downloads a MongoDB server binary (~880 MB) for the in-memory test database.

### Local database

```powershell
docker compose up -d mongo      # or, without Docker: npm run db:memory  (data is lost on exit)
Copy-Item apps/api/.env.example apps/api/.env   # then set PASSWORD_PEPPER (see the file) and MONGODB_URI
npm run db:migrate    # creates collections and indexes
npm run db:seed       # permissions, initial roles, departments, menu, settings (idempotent)
```

### First administrator

There is no self-registration. Create the first administrator from the command line; it prints a
one-time temporary password, which must be changed at first sign-in:

```powershell
npm run admin:create -- --email admin@example.com --name "Your Name" --employee-id ADM-001
```

### Run the app

```powershell
npm run dev -w @spera-tea/api   # API on http://localhost:4000
npm run dev -w @spera-tea/web   # web on http://localhost:3000 (proxies /api to the API)
```

Open http://localhost:3000 and sign in. Set `APP_ORIGIN` in `apps/api/.env` to the exact address you
open in the browser; the API rejects state-changing requests from any other origin.

### Checks

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e                       # Playwright end-to-end (uses the installed Edge; see docs/testing.md)
npm run perf -w @spera-tea/api    # performance check with a year of data
bash deploy/smoke-test.sh         # production containers end to end (needs Docker; see docs/deployment.md)
```

What each suite covers: [docs/testing.md](docs/testing.md). Security review: [docs/SECURITY-REVIEW-PHASE-7.md](docs/SECURITY-REVIEW-PHASE-7.md).

## Phase log

| Phase | Status |
|---|---|
| 0 – Repository audit | Done – [report](docs/PHASE-0-AUDIT.md) |
| 1 – Architecture and MongoDB design | Done |
| 2 – Authentication, employees, roles, permissions, departments | Done |
| 3 – Employee tea request system | Done |
| 4 – Tea maker dashboard | Done |
| 5 – Real-time notifications | Done |
| 6 – Admin dashboard | Done |
| 7 – Testing and security | Done |
| 8 – Production deployment | Done – [guide](docs/deployment.md) |
