/** How many transactions to list, from the page address. */
export function transactionsLimit(raw: string | null | undefined): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n === 0) return 100;
  return Math.min(Math.max(Math.trunc(n), 25), 500);
}
