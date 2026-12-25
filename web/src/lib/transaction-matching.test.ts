import assert from "node:assert/strict";
import {
  BALANCE_ANCHOR_PREFIX,
  MATCH_AMOUNT_TOLERANCE_CENTS,
  MATCH_DATE_WINDOW_DAYS,
  balanceAnchorExternalId,
  isBalanceAnchorExternalId,
  isBankExternalId,
  pickBankMatches,
} from "@/lib/transaction-matching";

assert.equal(balanceAnchorExternalId("abc"), `${BALANCE_ANCHOR_PREFIX}abc`);
assert.equal(isBalanceAnchorExternalId("balance-anchor:abc"), true);
assert.equal(isBalanceAnchorExternalId("plaid:xyz"), false);
assert.equal(isBankExternalId("plaid:xyz"), true);
assert.equal(isBankExternalId("teller:xyz"), true);
assert.equal(isBankExternalId("balance-anchor:abc"), false);
assert.equal(isBankExternalId(null), false);
assert.ok(MATCH_AMOUNT_TOLERANCE_CENTS >= 0);
assert.ok(MATCH_DATE_WINDOW_DAYS >= 1);

// Two identical bank charges must not both claim the same manual entry.
{
  const bank = (id: string) => ({
    id,
    accountId: "a",
    amountCents: -500,
    occurredOn: "2026-12-10",
  });
  const manual = (id: string, extra = {}) => ({
    id,
    account_id: "a",
    amount_cents: -500,
    occurred_on: "2026-12-09",
    payee: "Lunch",
    external_id: null,
    ...extra,
  });
  const picks = pickBankMatches(
    [bank("b1"), bank("b2")],
    [manual("m1"), manual("other", { account_id: "z" }), manual("old", { occurred_on: "2026-11-01" })],
    new Set(),
  );
  assert.deepEqual(picks.map((p) => [p.bank.id, p.manual.id]), [["b1", "m1"]]);
  assert.equal(pickBankMatches([bank("b1")], [manual("m1")], new Set(["m1"])).length, 0);
}

console.log("transaction-matching.test.ts: ok");
