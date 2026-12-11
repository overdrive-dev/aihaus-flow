# Contract: ops safety

Classify every operational action as read-only observation, local, CI,
staging/homolog, production, destructive, or secret-touching. Higher risk wins.

Before execution, record exact prechecks, commands, expected evidence, smoke
checks, rollback, stop conditions, credential scope, and containment boundary.
Read-only/local work may proceed when the repository contract covers it.
Staging, production, destructive, or secret-touching actions require explicit
human approval and the appropriate external containment.

`tools/online-action-gate.mjs` blocks recognized promotion commands (including
`git push`, `gh pr merge`, `shopify app deploy`, Laravel Cloud `cloud`, and
`aihaus-publicar`) outside a fresh active flow when a host adapter
invokes it. The orchestrator or designated writer creates
`.aihaus/state/active-flow` with a non-empty flow identifier only after the
required human approval and removes it when the flow ends; empty or stale
(`> 12h`) sentinels are rejected so an uncleaned file does not leave the gate
open indefinitely. It records intent, not approval, so the gate stays advisory.
Laravel Cloud commands are gated conservatively, including unknown subcommands;
only standalone `-h`, `--help`, or `--version` are exempt. Cloud supports binary
paths, `.bat`/`.cmd`/`.exe` extensions, and `composer exec`.
Cloud prefixes `sudo`, `env`, and variable assignments are not parsed by the gate.
`aihaus-publicar` is gated wherever its token appears, including SSH/sudo,
absolute paths, and help/version flags. Shopify `app deploy` is also recognized
anywhere, including package wrappers and paths. Quoted text may be overblocked.
Arbitrary scripts such as `npm run deploy` / `npm run release` are not expanded;
`shopify app release` remains outside the recognized set.
This tool, hooks, and instruction files are not a sandbox or privilege boundary.
Least-privilege credentials, environment isolation, and provider controls remain
mandatory.

On Windows, check the shared `%LOCALAPPDATA%\ms-playwright` cache before any
`playwright install`, including wrappers. Reuse existing required browsers;
do not install them again. The garbage collector can remove versions used by
other projects. Missing browsers follow the approved project setup procedure,
never a browser installation on the shared host during tests.
