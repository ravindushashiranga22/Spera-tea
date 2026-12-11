# ADR-001: npm-workspaces monorepo with a separate Express API

- Status: Accepted (Phase 1, 2026-12-10)

## Context
The repository had no backend (Phase 0). The target needs REST + Socket.IO + MongoDB, and a Next.js UI.
Socket.IO needs a long-lived Node server; Next.js route handlers are request-scoped and not a reliable
host for persistent WebSocket connections. Frontend and backend must share validation rules.

## Decision
- One git repository, npm workspaces: `apps/api` (Express + Mongoose + Socket.IO), `apps/web` (Next.js),
  `packages/shared` (Zod schemas, permission catalog, status machine).
- `packages/shared` is compiled to `dist/` with `tsc`; both apps consume the compiled output.
- No extra monorepo tooling (Turborepo/Nx) – npm workspaces are enough at this size.

## Consequences
+ One PR can change contract, API and UI together; schemas cannot drift.
+ API scales and deploys independently of the web app.
- Two deployables instead of one; a reverse proxy (or Next.js rewrites in dev) keeps them same-origin.
