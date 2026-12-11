# Phase 0 – Repository Audit (summary)

Audited commit: `a6cef13` (`master`, 2024-09-28). Audit date: 2026-12-10. Read-only; nothing was changed.

## Headline

The repository contained **only a Create React App frontend**. There was **no backend, no database code,
no real-time layer and no working tests**. The frontend called an Express-style API on
`http://localhost:5000` that is not part of this repository. The legacy frontend is preserved unchanged in
[`legacy-cra/`](../legacy-cra) until the new web app reaches feature parity.

## Classification

| Area | Status |
|---|---|
| Login page (UI + basic validation) | Partially Implemented |
| Sign-up with client-chosen role (incl. `admin`) | Broken (privilege escalation) |
| Route guards (client only, `"shop"` vs `"Shop"` mismatch) | Broken |
| Employee menu (4 hardcoded drinks) | Partially Implemented |
| Orders page (all users see/complete/delete all orders; user id read from wrong key) | Broken |
| Tea Maker dashboard, Admin dashboard, RBAC, departments, notifications, reports | Missing |
| Backend, MongoDB layer, Socket.IO, tests, CI, Docker | Missing |
| UI stack (MUI + Bootstrap mixed, JS, CRA) | Needs Improvement |

## Inferred legacy API (code not present)

| Endpoint | Method | Body | Auth |
|---|---|---|---|
| `/auth/login` | POST | `{email,password}` → `{token,user:{_id,role}}` | none |
| `/user/register` | POST | `{firstName,lastName,email,password,role}` | none |
| `/order` | POST | `{name,quantity,image,userId,userRole}` | none |
| `/order` | GET | → all orders | none |
| `/order/:id` | PUT | `{isCompleted:true}` | none |
| `/order/:id` | DELETE | – | none |

## Security findings

| # | Finding | Severity |
|---|---|---|
| S1 | Self-registration with client-chosen role, including `admin` | Critical |
| S2 | Order APIs unauthenticated; any user can read/complete/delete any order | Critical |
| S3 | Authorization only in the client (`localStorage.role`) | Critical |
| S4 | Token in `localStorage` (XSS-readable) | High |
| S5 | No server-side logout / revocation / account-status checks | High |
| S6 | Client-supplied `userId`/`userRole` trusted | High |
| S7 | No rate limiting / CORS / CSRF strategy | Medium |
| S8 | `.gitignore` did not ignore `.env` | Medium (fixed in Phase 1) |
| S9 | Hardcoded HTTP API origin | Low |

No hardcoded credentials or secrets were found in the code or git history.

## Legacy bugs (for reference)

1. Login stores `user`, code reads `userId` → every order sent with `userId: null`.
2. Payload field `userId` vs filter field `orderedBy`.
3. Cancel = hard `DELETE`; no history.
4. Stored token never sent in requests.
5. Bundled image URL posted as order data; quantity sent as a string.
6. `isCompleted` forwarded to the DOM (React warning); empty-state `colSpan` wrong.
7. `App.test.js` is the CRA default and fails.
8. API origin hardcoded in 5 places.
