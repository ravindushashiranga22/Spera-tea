# Testing

| Layer | Where | Run | What it covers |
|---|---|---|---|
| Shared unit | `packages/shared/test` | `npm test` | Schemas, permission catalog, status machine, real-time payload guards |
| API unit + integration | `apps/api/test/*.test.ts` | `npm test` | Every endpoint through HTTP (supertest) against an in-memory MongoDB replica set: authentication, sessions, RBAC and privilege-escalation rules, ownership, validation, transactions and audit, reports, Socket.IO authentication, rooms and revocation, rate limits, response hardening |
| Web unit + component | `apps/web/src/**/*.test.ts(x)` | `npm test` | Navigation by permission, formatting, CSV safety; components rendered in jsdom (React Testing Library): login form validation and redirects, order form limits and server errors, tea shop card actions by permission, reject reason, dashboard widgets |
| End-to-end | `e2e/` (Playwright) | `npm run e2e` | The 15 scenarios of the project brief plus negative cases, in a real browser against the real API, web app and database |
| Performance | `apps/api/test/perf` | `npm run perf -w @spera-tea/api` | A year of data (≈60 000 requests): latency of the hot paths, index use of list queries |
| Production stack | `deploy/smoke-test.sh` | `bash deploy/smoke-test.sh` (Docker) | The real images behind Caddy: HTTPS redirect, hybrid post-quantum TLS, headers, sign-in, cookie flags, CSRF, rate limit, WebSocket over wss://, real-time delivery, non-root and read-only containers, least-privilege DB account, log hygiene, backup + restore (30 checks; also in CI) |

**Faking the clock in API tests.** Tests that sign in and fake the date (`vi.setSystemTime`) use
`futureMonday()` from `apps/api/test/helpers.ts`, not a fixed date. MongoDB's TTL sweep runs on the real clock,
so a session created at a fake date in the past (12-hour idle limit) is deleted partway through the run, and
the test fails with a 401 only some of the time.

## End-to-end tests

`npm run e2e` builds everything, then `e2e/stack.mjs` starts a throwaway stack: an in-memory database on port 27217,
migrations and seed, the API on 4000 and the built web app on 3000. It creates six accounts through the real API,
each with a random password for that run (written only to `e2e/.auth/creds.json`, which git ignores). Ports 3000,
3999, 4000 and 27217 must be free. The tests use the Microsoft Edge that ships with Windows, so no browser download
is needed; set `E2E_CHANNEL=chrome` to use Chrome. `npm run e2e:only` skips the build.

| # | Scenario | Spec |
|---|---|---|
| 1 | Employee login (and the session cookie is HttpOnly) | `01-auth` |
| 2 | Invalid login: generic message, same for unknown emails | `01-auth` |
| 3 | Employee creates a tea request | `02-tea-flow` |
| 4 | Tea maker receives it in real time (no reload) | `02-tea-flow` |
| 5–6 | Tea maker accepts; employee sees the update live | `02-tea-flow` |
| 7–8 | Preparing → Ready; employee gets the "ready" notification | `02-tea-flow` |
| 9 | Tea maker marks it delivered; full history recorded | `02-tea-flow` |
| 10 | Another employee cannot see or change it (404/403, not in their list) | `02-tea-flow` |
| 11 | Employee cannot reach admin functions (UI shows "No access", API answers 403) | `03-access-and-roles` |
| 12–14 | Admin creates a role, grants a permission, assigns it; it works at once, and grants nothing more | `03-access-and-roles` |
| 15 | Deactivated user: open session ends at once, sign-in refused | `03-access-and-roles` |
| – | Signed-out visitors are sent to sign in; sign-out invalidates the cookie on the server | `01-auth` |
| – | Cross-origin writes refused; no privilege escalation by a tea maker; audit log records the changes | `03-access-and-roles` |

On failure, Playwright keeps a trace and screenshots in `test-results/` and an HTML report in `playwright-report/`
(both git-ignored).

## Performance baseline (Phase 7, development laptop)

60 265 requests, 300 people, one year; times through the full HTTP stack, 15 runs (reports 5).

| Path | p50 | p95 |
|---|---|---|
| Tea shop queue | 17 ms | 28 ms |
| My requests | 14 ms | 18 ms |
| All requests, page 1 (with total count) | 78 ms | 88 ms |
| All requests, one month, filtered | 34 ms | 55 ms |
| Unread notifications count | 10 ms | 12 ms |
| Report: summary, whole year | 969 ms | 983 ms |
| Report: requests per day, whole year | 305 ms | 350 ms |
| Report: tea consumption, whole year | 332 ms | 355 ms |
| Report: employees, whole year | 653 ms | 702 ms |
| Report: tea makers, whole year | 1 328 ms | 1 434 ms |

All four list queries (queue, mine, all, by department) use an index and examine only the 20 documents they return.
Year-long reports aggregate every request in the range; they are admin-only and occasional, so 1–1.5 s is
acceptable. If the office grows by an order of magnitude, pre-aggregated daily totals would be the next step.
