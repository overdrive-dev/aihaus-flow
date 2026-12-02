import assert from "node:assert/strict";
import test from "node:test";
import { consumeToken } from "../src/token-window.mjs";

test("consumes a token below the limit using counter increment", () => {
  assert.deepEqual(consumeToken(0, 3), { allowed: true, used: 1, remaining: 2 });
  assert.deepEqual(consumeToken(2, 3), { allowed: true, used: 3, remaining: 0 });
});

test("blocks consumption once the window limit is reached", () => {
  assert.deepEqual(consumeToken(3, 3), { allowed: false, used: 3, remaining: 0 });
});

test("rejects invalid used counts or window limits", () => {
  assert.throws(() => consumeToken(-1, 3), RangeError);
  assert.throws(() => consumeToken(1.5, 3), RangeError);
  assert.throws(() => consumeToken(0, 0), RangeError);
});
