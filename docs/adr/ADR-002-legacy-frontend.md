# ADR-002: Keep the legacy CRA app in `legacy-cra/` until parity

- Status: Accepted (Phase 1, 2026-12-10)

## Context
The original CRA app is broken (no backend, client-side-only access control) but is the only record of
the intended user flows. The root folder must become the workspace root.

## Decision
Move it unchanged with `git mv` to `legacy-cra/` (history preserved). It is not a workspace and is not
built in CI. Its drink images are reused as seed assets. Delete it after the new web app covers the
employee and tea-maker flows (end of Phase 4), with approval.

## Consequences
+ Nothing is lost; flows can be compared.
- The legacy app cannot run (its API never existed here) – documented in `legacy-cra/README.md`.
