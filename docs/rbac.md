# RBAC design

## Principles

1. **Permissions are capabilities the code enforces.** They are defined once in
   `packages/shared/src/permissions.ts` and synced into the `permissions` collection by the seed.
   Admins can read them and edit descriptions, but cannot create new codes — a permission without code
   that enforces it would be a false sense of security (ADR-004).
2. **Roles are data.** Created, renamed, (de)activated and given permissions at runtime by anyone holding
   `MANAGE_ROLES`. No source code compares role names. The initial nine roles are seed data only.
3. **Users may hold several roles.** Effective permissions = union of `permissionCodes` of the user's
   **active** roles. Inactive users have no permissions (and no sessions).
4. **Departments are not roles.** A department never grants anything.
5. **Enforcement is on the server**, in two layers:
   - route guard `requirePermission(code, …)` — coarse "may call this endpoint";
   - service checks — ownership (`requestedBy == me`), assignment, status machine, privilege escalation.

## Permission catalog

| Code | Group | Meaning |
|---|---|---|
| `CREATE_TEA_REQUEST` | Tea requests | Submit a request for oneself |
| `VIEW_OWN_REQUESTS` | Tea requests | List / read requests where `requestedBy == me` |
| `CANCEL_OWN_REQUEST` | Tea requests | Cancel own request (status rules apply) |
| `VIEW_ALL_REQUESTS` | Tea requests | List / read any request |
| `MANAGE_TEA_REQUESTS` | Tea queue | Access the tea queue (dashboard + `queue:tea` socket room) |
| `ACCEPT_TEA_REQUEST` | Tea queue | `PENDING → ACCEPTED` |
| `REJECT_TEA_REQUEST` | Tea queue | `PENDING → REJECTED` (reason required) |
| `UPDATE_REQUEST_STATUS` | Tea queue | `ACCEPTED → PREPARING → READY → DELIVERED` |
| `MANAGE_EMPLOYEES` | Administration | Create/edit/(de)activate employees, reset passwords |
| `MANAGE_ROLES` | Administration | Create/edit/(de)activate roles, assign roles to users |
| `MANAGE_PERMISSIONS` | Administration | Change which permissions a role holds; edit permission descriptions |
| `MANAGE_DEPARTMENTS` | Administration | CRUD departments |
| `MANAGE_TEA_MENU` | Administration | CRUD tea items, availability |
| `VIEW_REPORTS` | Administration | Dashboards and reports |
| `MANAGE_SYSTEM_SETTINGS` | Administration | Edit `settings` |
| `VIEW_AUDIT_LOGS` | Administration | Read `auditLogs` |

## Seed roles (initial data – editable at runtime)

| Role | Permissions |
|---|---|
| Software Engineer, QA Engineer, Business Analyst, Robotic Engineer, HR Manager, Assistant HR, Graphic Designer | `CREATE_TEA_REQUEST`, `VIEW_OWN_REQUESTS`, `CANCEL_OWN_REQUEST` |
| Tea Maker / Shop Operator | `VIEW_ALL_REQUESTS`, `MANAGE_TEA_REQUESTS`, `ACCEPT_TEA_REQUEST`, `REJECT_TEA_REQUEST`, `UPDATE_REQUEST_STATUS` |
| Admin | all permissions |

The seed **creates roles only if missing** and never overwrites permissions an admin has changed.

## Privilege-escalation rules (enforced in services)

- **Grant ceiling:** a user may only assign to a role, or assign a role to a user, permissions they
  themselves currently hold. (An admin with all permissions is unaffected; a delegated "HR" role with
  `MANAGE_EMPLOYEES` + `MANAGE_ROLES` cannot hand out `MANAGE_SYSTEM_SETTINGS`.)
- **No self-elevation:** a user cannot change their own roles or deactivate themselves.
- **Last administrator guard:** "administrator" = an active user holding, through active roles, all of
  `MANAGE_EMPLOYEES`, `MANAGE_ROLES`, `MANAGE_PERMISSIONS`. Any operation that would leave **zero** such
  users (deactivate user, remove role from user, deactivate role, remove one of those permissions from a
  role, delete role) is refused with `409 LAST_ADMIN`. Checked inside the same transaction as the write.
- **Role deletion:** only when no user holds it; otherwise deactivate. Seeded roles are flagged
  `isSystem` only for display — they can still be renamed/deactivated subject to the last-admin guard.

## Display names vs. enforcement
- Each privilege has an internal `code` (used by authorization checks, stored on roles, sent in API calls) and a plain-English `title` in the shared catalog (`packages/shared/src/permissions.ts`, `permissionTitle()`). Screens, error messages and the audit log show titles; codes are never rendered.
- Sections (Tea requests, Tea shop queue, People & access, Departments & settings) and presets (Standard employee, Tea shop staff, HR / operations, Full access) are a display layer in `apps/web/src/lib/privileges.ts`. Presets only change the editor's selection; nothing is saved until **Save changes**.
- Enforcement is unchanged and server-only: every request re-checks the codes held through active roles, the grant ceiling and the last-administrator guard. Hiding or locking a switch in the browser is guidance, not security. After a save the server tells open sessions to refresh (`revalidateAll`), so new privileges apply at once.

## Self-registration (sign-up)
- Anyone can open `/register` and request an account: full name, work email, **role** (no default; the person must choose) and their own password. No department: the administrator chooses it in the **Approve** dialog, and the server refuses to activate an account without one. There is no employee-ID field: the server assigns `SU-` + 8 random characters, which an administrator can change under Edit details.
- The work email is suggested from the full name (`kamal@local.com`, then `kamal.perera@`, `kamalp@`, `kamal` + 2 digits; the domain is `SUGGESTED_EMAIL_DOMAIN` in `apps/web/src/lib/email-suggestions.ts`). Typing in the field turns suggestions off; clearing it or **Suggest another** turns them back on. If the suggested address is taken (409, field `email`), the form moves to the next suggestion and asks the person to submit again.
- Only roles an administrator opened for sign-up (`selfRegistration`, the **Open for sign-up** switch on a role, needs `MANAGE_ROLES`) and that are active are offered and accepted; the server checks the role id, never trusting the form. Plain employee roles start open on new installs; Admin and Tea Maker never are. The seed does not change existing roles.
- The account is created **PENDING**: no session, no permissions. Signing in answers `ACCOUNT_PENDING` (only after a correct password, so it doesn't reveal which emails exist).
- Everyone whose active role has `MANAGE_EMPLOYEES` gets a bell notification (`ACCOUNT_REGISTERED`, live) when someone signs up; the Overview shows a banner and the Employees menu item a count badge, all linking to `/admin/employees?status=PENDING`.
- An administrator with `MANAGE_EMPLOYEES` sees a banner on Employees, checks the requested role (and can change it), then **Approves** (→ ACTIVE) or **Rejects** (→ INACTIVE; the record is kept, nothing is deleted). Audit actions: `EMPLOYEE_REGISTERED`, `EMPLOYEE_APPROVED`, `EMPLOYEE_REJECTED`, `LOGIN_BLOCKED_PENDING`. No account can be put back into PENDING.
- The "Request sent" page follows its own request live: sign-up returns a private status key (kept in that tab's sessionStorage; the server stores only its SHA-256), and the page asks `POST /auth/register/status` every 5 s while visible, switching to "approved" or "not approved" by itself. A key reveals only its own account's status.
- Known trade-off: the sign-up form says when an email is already registered (409), which reveals that it exists. Acceptable for an internal office app; rate limiting slows guessing.

## Tea Maker identification

There is no "tea maker" role check. The Tea Shop dashboard and `queue:tea` room are available to any
user holding `MANAGE_TEA_REQUESTS`. Replacing or adding a tea maker = assigning a role that has it.
Accepting a request sets `assignedTo` to the accepting user; later transitions by another queue operator
are allowed (take-over) and recorded in the status history.

## Permission resolution and caching

Per request: load session → user (`status`, `roleIds`) → roles (`isActive`, `permissionCodes`) in one
indexed query. At internal-app scale this is cheap; no cache in Phase 2. If profiling later shows a need,
add a short in-process cache invalidated by a `roles.updatedAt` / `users.authVersion` check.
