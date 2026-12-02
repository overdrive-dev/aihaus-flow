import { increment } from "./counter.mjs";

// shortcut: single-process state object, move to shared store when multi-worker
export function consumeToken(used, limit) {
  if (!Number.isInteger(used) || used < 0) {
    throw new RangeError("used must be a non-negative integer");
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("limit must be a positive integer");
  }
  if (used >= limit) {
    return { allowed: false, used, remaining: 0 };
  }
  const next = increment(used);
  return { allowed: true, used: next, remaining: limit - next };
}
