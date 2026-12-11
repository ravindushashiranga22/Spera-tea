# ADR-004: Dynamic roles over a code-seeded permission catalog

- Status: Accepted (Phase 1, 2026-12-10)

## Context
Roles must be managed at runtime without code changes. The brief also mentions "create permissions if
supported by the design". A permission is only meaningful if some code path checks it.

## Decision
- Permission codes are declared once in `packages/shared/src/permissions.ts` and upserted into the
  `permissions` collection by the seed. Admins can edit descriptions and assign/remove permissions on
  roles; they cannot invent new codes.
- Roles (`roles` collection) are fully dynamic; users hold `roleIds[]` (multiple roles).
- Routes declare `requirePermission(...)`; services enforce ownership, grant ceiling, no self-elevation
  and the last-administrator guard (see `docs/rbac.md`).
- No code compares role names. The nine initial roles exist only in seed data.

## Consequences
+ New roles (e.g. "Night Tea Maker") work without deployment.
+ The UI can show every permission with a description.
- A genuinely new capability needs a code change plus a new catalog entry – which is correct, since it
  needs new enforcement code anyway.
