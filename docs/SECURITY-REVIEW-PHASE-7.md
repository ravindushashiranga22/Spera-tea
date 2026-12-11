# Security review – Phase 7

Scope: the whole application as of Phase 7 (API, web app, real-time channel, configuration), checked against
section 14 of the project brief. Method: code reading, the automated tests listed in [testing.md](testing.md)
(including new regression tests for every fix below), `npm audit`, and the end-to-end run. No credentials or
secrets appear in this report.

## Findings fixed in this phase

| # | Finding | Risk | Fix | Test |
|---|---|---|---|---|
| S1 | Socket re-checks (on role change, revocation and the 60 s sweep) refreshed the session's idle timer. An unattended open tab kept its session alive until the absolute limit (7 days) instead of the idle limit (12 h). | Medium | `resolveSession(…, { touch: false })` for socket checks; only the user's own API requests extend a session | `realtime.api.test.ts`: "re-checking sockets never extends the session…", plus "a session that idles out is dropped…" (fails without the fix) |
| S2 | No general API rate limit: only sign-in and password change were limited. | Medium | Per-session limit across the API (`API_RATE_LIMIT_PER_MINUTE`, default 300/min; per IP when signed out; `/health` exempt). Keyed by session so colleagues behind one office NAT address are not throttled together | `security.api.test.ts` |
| S3 | No limit on Socket.IO connections per user. | Low | At most 10 sockets per user (one per tab); more are refused with `TOO_MANY_CONNECTIONS` | `realtime.api.test.ts` |
| S4 | The browser trusted the shape of real-time events. | Low | Events are checked against the shared contract (`isTeaRequestEvent`, `isNotificationEvent`); malformed ones are ignored | `packages/shared/test/realtime.test.ts` |
| S5 | No Content-Security-Policy on the web app. | Low | CSP: everything same-origin; `object-src 'none'`, `frame-ancestors 'none'`, `base-uri` and `form-action 'self'`. `script-src` keeps `'unsafe-inline'` because Next.js inlines its bootstrap scripts (a nonce would make every page dynamic); there is no user-supplied HTML anywhere, which is the main XSS defence | build + end-to-end run under the policy |

## Confirmed in place (with tests)

**Authentication.** Argon2id with a server-side pepper (ADR-007); identical message and timing for unknown email
and wrong password; account status revealed only after a correct password; failed, blocked and successful sign-ins
audited; login rate limits per IP and per account; session fixation defence; 256-bit opaque session tokens stored
only as SHA-256 hashes; HttpOnly, SameSite=Lax cookies (Secure behind HTTPS); idle and absolute expiry; sign-out,
deactivation and password change revoke sessions, and open sockets are disconnected.

**Authorization.** Every route declares its permissions and the check runs on the server before input
validation; roles and permissions are data, not code; ownership enforced (other people's requests answer 404, so
existence is not revealed); grant ceiling (nobody can grant a permission they do not hold) and last-admin guards;
the web app's navigation and page gates are convenience only.

**API.** Zod validation of every body, query and parameter (unknown fields rejected); the simple query parser (no
`a[b]=` objects, so no operator injection); 32 KB body limit; Origin check on every state-changing request (CSRF);
helmet headers; `Cache-Control: no-store`; errors carry a code, a message and a request id, never a stack trace;
no password hashes or tokens in any response or in the audit log; request logs omit query strings.

**Web.** No `dangerouslySetInnerHTML` or `eval`; no secrets in the bundle (only the API origin, server-side);
`localStorage` holds only the sound and theme (light/dark) preferences; CSV exports neutralise formula injection; menu images limited to
site paths.

**Database.** Connection string from the environment only; TLS required in production (the API refuses to start
without it); the running API needs only `readWrite` on its own database, because indexes are created by migrations
(least-privilege accounts added to [database.md](database.md) in this phase); `.env` files and the end-to-end
credentials file are git-ignored (checked with `git check-ignore`).

**Real-time.** Sockets authenticate with the session cookie and are re-checked on every permission-relevant
change; rooms are chosen by the server (`user:<id>`, `queue:tea` only with the tea shop permission); clients cannot
join rooms or publish events; payloads carry no personal data beyond what the recipient may already see.

**Dependencies.** `npm audit`: 0 vulnerabilities. `package-lock.json` pins every installed version; API, shared and
test dependencies are exact in `package.json`, while some web UI-kit packages keep the `^` ranges their installer
wrote (the lockfile still governs `npm ci`).

## Reviewed, accepted, carried forward

| Item | Why it is acceptable now | When to revisit |
|---|---|---|
| Rate limits use an in-memory store | Correct for one API instance | Phase 8, if the API is scaled out (shared store) |
| `script-src 'unsafe-inline'` | See S5; no user HTML is rendered | If nonce-based CSP becomes compatible with static pages |
| Transport encryption (HTTPS, hybrid post-quantum TLS) | Terminated at the reverse proxy | Done in Phase 8: Caddy, ADR-008 |
| A user with `MANAGE_TEA_REQUESTS` but no permission for a particular step learns the request's current status from the 409 reply | Only tea shop staff hold that permission, and they see the queue anyway | No change planned |
