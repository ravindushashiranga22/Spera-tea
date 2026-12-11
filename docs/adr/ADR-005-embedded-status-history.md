# ADR-005: Embed request status history in `teaRequests`

- Status: Accepted (Phase 1, 2026-12-10)

## Context
The brief proposes a separate `requestStatusHistory` collection. A request has at most ~6 transitions,
history is always read with the request, and each transition must be atomic with the status update.

## Decision
Store history as `teaRequests.statusHistory: [{from, to, by, at, reason}]` (bounded, max 20), appended in
the same `findOneAndUpdate` that changes `status`.

## Consequences
+ No join, no transaction needed for a transition, history can never disagree with `status`.
+ Reports can still `$unwind` history (e.g. accept→deliver durations).
- Cross-request history queries (e.g. "all transitions by tea maker X") use a multikey index
  `{"statusHistory.by":1}` if needed. If audit needs outgrow this, add a separate collection later.
