# ADR-003: Opaque server-side sessions in an HttpOnly cookie

- Status: Accepted (Phase 1, 2026-12-10)

## Context
Requirements: secure cookie-based auth, immediate effect of deactivation and role changes, authenticated
Socket.IO, no tokens readable by JavaScript (Phase 0 finding S4).

## Decision
- Login creates a 32-byte random session id (`crypto.randomBytes`), sent as cookie `tea_sid`
  (`HttpOnly`, `Secure` in production, `SameSite=Lax`, `Path=/`). Only its SHA-256 is stored in `sessions`.
- Idle timeout 12 h (sliding, `lastSeenAt` updated at most every 5 min), absolute lifetime 7 days,
  TTL index removes expired documents.
- Logout deletes the session; deactivation, password reset and password change delete all of the user's sessions.
- CSRF: `SameSite=Lax` + strict `Origin` check on non-GET requests.
- Passwords: Argon2id via the `argon2` package (native, prebuilt binaries for Node 24 on Windows/Linux).
- Socket.IO handshake reads the same cookie.
- Implemented without `express-session` (≈40 lines over our own `sessions` model) to keep full control
  over hashing and revocation.

## Alternatives rejected
- JWT access + refresh tokens: revocation needs a denylist anyway; more moving parts for an internal app.
- `localStorage` tokens: XSS-readable.
