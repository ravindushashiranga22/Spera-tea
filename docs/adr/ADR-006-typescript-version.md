# ADR-006: Pin TypeScript 6.0

- Status: Accepted (Phase 1, 2026-12-10)

## Context
`npm view typescript` reports 7.0.2 as latest (the native compiler). `typescript-eslint@8.75.0` declares
peer `typescript: ">=4.8.4 <6.1.0"` (checked 2026-12-10), so 7.x would break linting.

## Decision
Use `typescript@~6.0.3` in all workspaces. Revisit when typescript-eslint supports 7.x.
