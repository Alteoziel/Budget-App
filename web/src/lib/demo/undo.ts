import type { DemoData } from "@/lib/demo/data";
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

export function undoChange(before: DemoData, after: DemoData, now: DemoData): DemoData {
  const assigned = { ...now.assigned };
  for (const key of new Set([...Object.keys(before.assigned), ...Object.keys(after.assigned)])) {
    const was = before.assigned[key] ?? 0;
    const became = after.assigned[key] ?? 0;
    if (was !== became) assigned[key] = undoneAmount(was, became, assigned[key] ?? 0);
  }
  return {
    groups: undoRows(before.groups, after.groups, now.groups),
    categories: undoRows(before.categories, after.categories, now.categories),
    accounts: undoRows(before.accounts, after.accounts, now.accounts),
    transactions: undoRows(before.transactions, after.transactions, now.transactions),
    assigned,
  };
}
