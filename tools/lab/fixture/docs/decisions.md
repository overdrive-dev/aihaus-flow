# Decisions

## ADR-001 — Token windows reuse increment() and enforce positive integer limits

- **Status:** accepted
- **Decision:** `consumeToken` in `src/token-window.mjs` delegates step counting
  to `increment` in `src/counter.mjs` rather than duplicating arithmetic, and
  rejects non-integer or non-positive limits at the boundary.
