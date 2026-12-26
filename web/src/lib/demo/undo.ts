import type { DemoData } from "@/lib/demo/data";
import { isBalanceAnchorExternalId } from "@/lib/transaction-matching";
import { undoneAmount } from "@/lib/undo-amount";

type Row = { id: string };

/** Take one change back out of a list, leaving anything edited since alone. */
function undoRows<T extends Row>(before: T[], after: T[], now: T[]): T[] {
  if (before === after) return now;
  const was = new Map(before.map((row) => [row.id, row]));
  const became = new Map(after.map((row) => [row.id, row]));
  const result = now.flatMap((row) => {
    const old = was.get(row.id);
    const changed = became.get(row.id);
    if (!changed || old === changed) return [row];
    if (!old) return []; // added by the change
    const restored = { ...row };
    for (const key of Object.keys(changed) as Array<keyof T>) {
      if (old[key] !== changed[key]) restored[key] = old[key];
    }
    return [restored];
  });
  const present = new Set(now.map((row) => row.id));
  const deleted = before.filter((row) => !became.has(row.id) && !present.has(row.id));
  return [...result, ...deleted];
}

/**
 * Undo one change, in any order. Whatever was deleted since stays deleted, so
 * nothing is left pointing at a category, group or account that isn't there.
 */
export function undoChange(
  before: DemoData,
  after: DemoData,
  now: DemoData,
): { ok: true; data: DemoData } | { ok: false; error: string } {
  const groups = undoRows(before.groups, after.groups, now.groups);
  const accounts = undoRows(before.accounts, after.accounts, now.accounts);
  const categories = undoRows(before.categories, after.categories, now.categories);
  const groupIds = new Set(groups.map((group) => group.id));
  const accountIds = new Set(accounts.map((account) => account.id));
  const categoryIds = new Set(categories.map((category) => category.id));
  if (categories.some((category) => !groupIds.has(category.group_id))) {
    return { ok: false, error: "Its group was deleted. Undo that first." };
  }

  const current = new Set(now.transactions.map((txn) => txn.id));
  const corrections = new Set(now.transactions.flatMap((txn) => (isBalanceAnchorExternalId(txn.external_id) ? [txn.external_id] : [])));
  const transactions = undoRows(before.transactions, after.transactions, now.transactions)
    // An account has one balance correction; a newer one replaces this one.
    .filter((txn) => current.has(txn.id) || !corrections.has(txn.external_id))
    .map((txn) => (txn.category_id && !categoryIds.has(txn.category_id) ? { ...txn, category_id: null } : txn));
  if (transactions.some((txn) => !accountIds.has(txn.account_id))) {
    return { ok: false, error: "Its account was deleted. Undo that first." };
  }

  const assigned = { ...now.assigned };
  for (const key of new Set([...Object.keys(before.assigned), ...Object.keys(after.assigned)])) {
    if (!categoryIds.has(key.split("|")[0]!)) continue;
    const was = before.assigned[key] ?? 0;
    const became = after.assigned[key] ?? 0;
    if (was !== became) assigned[key] = undoneAmount(was, became, assigned[key] ?? 0);
  }
  return { ok: true, data: { groups, categories, accounts, transactions, assigned } };
}
