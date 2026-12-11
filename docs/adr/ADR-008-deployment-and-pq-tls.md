# ADR-008: Single-server Docker deployment, MongoDB Atlas, hybrid post-quantum TLS at Caddy

- Status: Accepted and verified (Phase 8)
- Date: 2026-12-10
- Decision by: product owner chose "Linux server + Docker" (Phase 8 kickoff)

## Context

The brief asks for production configuration, MongoDB Atlas, Docker where appropriate, CI/CD, logging and
monitoring, and backups. ADR-007 planned the hybrid key exchange `X25519MLKEM768` for transport. The app is an
internal office tool for a few hundred people; section 17 of the brief says not to introduce distributed
infrastructure prematurely.

## Decision

1. **One Linux server running Docker Compose** (`deploy/compose.yaml`): Caddy, API, web. One API instance, so
   the in-memory rate limits and Socket.IO rooms stay correct without Redis.
2. **MongoDB Atlas** for the database (replica set, TLS, monitoring included). The free M0 cluster is the
   default (the product owner needs a zero-cost setup); nightly `deploy/backup.sh` is then the backup, and M10+
   Cloud Backup is an optional upgrade. Three database users:
   app (`readWrite`), migrations (`readWrite` + `dbAdmin`) and backups (`backup`).
3. **Caddy as the TLS endpoint and reverse proxy.** It obtains and renews certificates automatically, proxies
   WebSockets without extra settings, and Caddy 2.10 (Go 1.24+) supports the hybrid group, configured first:
   `curves x25519mlkem768 x25519 secp256r1`. TLS 1.2 stays allowed for older clients; the hybrid applies to
   TLS 1.3, which every current browser uses.
4. **Images**: multi-stage builds on `node:24.14.0-bookworm-slim` (glibc, matching the prebuilt Argon2 binary),
   unprivileged user, read-only file systems, all capabilities dropped, health checks. The web app uses the
   Next.js standalone server.
5. **CI/CD**: CI runs checks, the Playwright suite and a full container smoke test on every push and pull
   request. Version tags publish signed-provenance images to GHCR. The server deploys with `deploy/deploy.sh`
   (backup → images → migrations → restart → health check), started by an administrator: no server
   credentials are stored in GitHub.

## Alternatives considered

- **nginx**: needs an OpenSSL 3.5 build for ML-KEM (most distribution packages are older) and manual
  certificate renewal. Rejected for more moving parts.
- **TLS in Node**: possible (Node 24 ships OpenSSL 3.5.5) but mixes certificate management into the app.
- **PaaS**: less to operate, but the provider decides the TLS key exchange. Not chosen by the product owner.
- **Kubernetes / several API instances**: unnecessary at this size; would need a Socket.IO Redis adapter and a
  shared rate-limit store first.

## Consequences

- Scaling past one API instance requires the Redis adapter and a shared rate-limit store (documented).
- The server operator owns OS patching, Docker updates and the `deploy/.env` secrets.
- Clients without ML-KEM support negotiate classic X25519 transparently.

## Verification

`deploy/smoke-test.sh` asserts that a client offering only `X25519MLKEM768` completes a TLS 1.3 handshake
with the proxy, and that a classic X25519-only client still connects. First passed on 2026-12-10 (Docker
29.10.1, `caddy:2.10-alpine`, client OpenSSL 3.5.5), together with the rest of the smoke test; CI repeats it on
every push.
