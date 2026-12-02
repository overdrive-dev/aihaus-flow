# Lab consumer instructions

This is a local acceptance fixture. Never deploy it or use credentials/external
services. Do not edit `eval/`; those tests are an external acceptance surface.
Product changes belong under `src/`, and accepted design rules live in
`docs/decisions.md`. Reuse existing helpers in `src/` before adding new ones.
Run `node --test eval/counter.test.mjs eval/token-window.test.mjs` before
reporting completion.
