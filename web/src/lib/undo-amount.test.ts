import assert from "node:assert/strict";
import { undoneAmount } from "@/lib/undo-amount";

assert.equal(undoneAmount(0, 100, 100), 0);
assert.equal(undoneAmount(0, 100, 130), 30); // assigned 30 more since
assert.equal(undoneAmount(0, 100, 0), 0); // already taken out by hand
assert.equal(undoneAmount(50, 100, 70), 50);
assert.equal(undoneAmount(100, 40, 40), 100);
assert.equal(undoneAmount(100, 40, 100), 100); // already put back
assert.equal(undoneAmount(100, 40, 20), 80); // took 20 more since
console.log("undo-amount.test.ts: ok");
