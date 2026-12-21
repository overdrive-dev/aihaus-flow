# ICM field guide

Use progressive context loading. Each stage has one job and budgets keep the entry point small.

| Layer | Purpose | Budget |
|---|---|---|
| L0 | AGENTS.md, repository entry point and routing | 800 estimated tokens and 50 lines |
| L1 | MAP.md locates rooms, each CONTEXT.md routes one kind of work | MAP 50 lines, each room 450 estimated tokens and 80 lines |
| L2 | Roles give Inputs, Process, Outputs. Guides teach the method. | Load the selected stage |
| L3 | Contracts carry reusable normative rules | 200 lines per contract |
| L4 | Receipts and historical outputs | Retrieve only needed evidence |

Two Reads Rule: after the entry point and map, read the matching CONTEXT.md and one role before opening only the named contract sections needed for the decision. An Inputs row names its source, file, heading or anchor, and why. Outputs name artifact, location, and format. Markdown links and inline paths route to context files. Resolve relative paths from their document. Use the .aihaus/ prefix for repository paths. MAP-to-room navigation stays inside L1. Use forward links L0 → L1 → L2 → L3 or L4. Use references to L4 for audit evidence only. Learn rules from the current normative source, never from old outputs.

Prevent-not-compress: move repeated procedure to its one normative home before it bloats routing. Keep identifiers and citations so readers can find the rule. Run a Cold Walk Test with a fresh session and real task. Record what it opened, whether it found the right rule, and whether its output was usable. If a selected model or backup drifts, tune one Inputs, Process, or Outputs stage at L2 and repeat the same walk. Keep L0 within budget and keep a common contract across vendors.
