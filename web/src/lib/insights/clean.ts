import { isBalanceAnchorExternalId } from "@/lib/transaction-matching";

/**
 * Decides which stored transactions are real spending or income.
 *
 * The transactions table also holds money moving between the family's own
 * accounts, balance corrections, imported YNAB monthly totals that overlap the
 * bank's own transactions, and copies left behind when a bank was connected
 * twice. Adding all of that up is what made older months wrong.
 */

export type LedgerRow = {
  id: string;
  account_id: string;
  category_id: string | null;
  amount_cents: number;
  occurred_on: string;
  payee: string | null;
  memo: string | null;
  external_id: string | null;
  import_batch_id: string | null;
  created_at: string;
  ignored?: boolean | null;
};

export type LedgerAccount = { id: string; name: string; account_type: string };

export const LEFT_OUT_REASONS = {
  transfer: "Moved between your accounts",
  correction: "Balance corrections",
  overlap: "Already counted another way",
  copy: "Copies from reconnecting a bank",
  ignored: "Marked as ignored",
} as const;
export type LeftOutReason = keyof typeof LEFT_OUT_REASONS;

export type CleanLedger = {
  counted: LedgerRow[];
  leftOut: Array<{ row: LedgerRow; reason: LeftOutReason }>;
  /** Set when the first month's history starts part-way through. */
  partialFrom: string | null;
};

/** Older versions recorded “Cover it” moves as transactions in this account. */
const MOVES_ACCOUNT = /^money exchanges$/i;
const YNAB_TOTAL = /^YNAB Reflect (income|expense)$/;
const CORRECTION = /^(balance adjustment|(manual )?starting balance|opening balance|reconciliation balance adjustment)$/i;
const TRANSFER_WORDS = /\b(transfer|xfer|trnsfr|auto ?pay|e-?pay|credit card|crd|card (payment|pymt|pmt))\b/i;
/** Says nothing except that money moved. */
const ONLY_TRANSFER = /^(internal|online|mobile|ach|external)?\s*transfer\b(\s*(to|from|:).*)?$/i;
const CARD_PAYMENT = /\b(payment|pymt|pmt|thank you|auto ?pay)\b/i;

const DAY_MS = 86_400_000;
const PAIR_DAYS = 5;
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
const payeeOf = (row: LedgerRow) => (row.payee ?? "").trim();
const isBankRow = (row: LedgerRow) => (row.external_id ?? "").startsWith("plaid:");
const isYnabTotal = (row: LedgerRow) => YNAB_TOTAL.test(row.memo ?? "");

/** A new batch that mostly repeats what is there came from a second connection. */
const RELINK_GAP_MS = 30 * 60_000;
const RELINK_MIN_REPEATS = 5;
const RELINK_MIN_SHARE = 0.6;

export function findReconnectCopies(rows: LedgerRow[]): Set<string> {
  const copies = new Set<string>();
  const byAccount = new Map<string, LedgerRow[]>();
  for (const row of rows) {
    if (!isBankRow(row)) continue;
    const list = byAccount.get(row.account_id);
    if (list) list.push(row);
    else byAccount.set(row.account_id, [row]);
  }

  for (const list of byAccount.values()) {
    list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    const seen = new Map<string, LedgerRow[]>();
    const key = (row: LedgerRow) =>
      `${row.occurred_on}|${row.amount_cents}|${payeeOf(row).toLowerCase()}`;
    let start = 0;
    while (start < list.length) {
      let end = start + 1;
      while (
        end < list.length &&
        Date.parse(list[end]!.created_at) - Date.parse(list[end - 1]!.created_at) < RELINK_GAP_MS
      ) {
        end += 1;
      }
      const batch = list.slice(start, end);
      const used = new Map<string, number>();
      const pairs: Array<[older: LedgerRow, newer: LedgerRow]> = [];
      for (const row of batch) {
        const k = key(row);
        const index = used.get(k) ?? 0;
        const older = seen.get(k)?.[index];
        if (!older) continue;
        used.set(k, index + 1);
        pairs.push([older, row]);
      }
      const reconnected =
        pairs.length >= RELINK_MIN_REPEATS && pairs.length / batch.length >= RELINK_MIN_SHARE;
      const dropped = new Set<string>();
      if (reconnected) {
        for (const [older, newer] of pairs) {
          // Keep whichever copy someone has sorted into a category.
          const drop = older.category_id && !newer.category_id ? newer : older;
          dropped.add(drop.id);
          copies.add(drop.id);
        }
      }
      for (const row of batch) {
        if (dropped.has(row.id)) continue;
        const k = key(row);
        seen.set(k, [...(seen.get(k) ?? []).filter((r) => !dropped.has(r.id)), row]);
      }
      start = end;
    }
  }
  return copies;
}

/** Both halves of money moving between two of the family's own accounts. */
export function findTransfers(rows: LedgerRow[], accounts: LedgerAccount[]): Set<string> {
  const isCard = new Map(accounts.map((a) => [a.id, a.account_type === "credit"]));
  const found = new Set<string>();
  const arrivals = new Map<number, LedgerRow[]>();
  for (const row of rows) {
    if (row.amount_cents <= 0) continue;
    const list = arrivals.get(row.amount_cents);
    if (list) list.push(row);
    else arrivals.set(row.amount_cents, [row]);
  }

  for (const out of rows) {
    if (out.amount_cents >= 0) continue;
    let best: LedgerRow | null = null;
    let bestGap = PAIR_DAYS + 1;
    for (const into of arrivals.get(-out.amount_cents) ?? []) {
      if (found.has(into.id) || into.account_id === out.account_id) continue;
      const gap = Math.abs(day(into.occurred_on) - day(out.occurred_on));
      if (gap >= bestGap) continue;
      const cardArrival = isCard.get(into.account_id) === true;
      const says =
        TRANSFER_WORDS.test(payeeOf(out)) ||
        TRANSFER_WORDS.test(payeeOf(into)) ||
        (cardArrival && CARD_PAYMENT.test(payeeOf(into)));
      const unsortedCardPayment = cardArrival && !out.category_id && !into.category_id;
      if (!says && !unsortedCardPayment) continue;
      best = into;
      bestGap = gap;
    }
    if (best) {
      found.add(out.id);
      found.add(best.id);
    }
  }

  for (const row of rows) {
    if (found.has(row.id)) continue;
    // Giving one of these a category is how someone says “this one counts”.
    if (row.category_id) continue;
    const payee = payeeOf(row);
    if (
      ONLY_TRANSFER.test(payee) ||
      (row.amount_cents > 0 && isCard.get(row.account_id) && CARD_PAYMENT.test(payee))
    ) {
      found.add(row.id);
    }
  }
  return found;
}

export function cleanLedger(rows: LedgerRow[], accounts: LedgerAccount[]): CleanLedger {
  const leftOut: CleanLedger["leftOut"] = [];
  const movesAccounts = new Set(
    accounts.filter((a) => MOVES_ACCOUNT.test(a.name.trim())).map((a) => a.id),
  );
  const drop = (from: LedgerRow[], reason: (row: LedgerRow) => LeftOutReason | null) =>
    from.filter((row) => {
      const why = reason(row);
      if (why) leftOut.push({ row, reason: why });
      return !why;
    });

  let kept = drop(rows, (row) => {
    if (row.ignored) return "ignored";
    if (movesAccounts.has(row.account_id)) return "transfer";
    if (isBalanceAnchorExternalId(row.external_id) || CORRECTION.test(payeeOf(row))) {
      return "correction";
    }
    return null;
  });

  const copies = findReconnectCopies(kept);
  kept = drop(kept, (row) => (copies.has(row.id) ? "copy" : null));

  // Itemised history (bank or YNAB register) beats YNAB's monthly totals, but
  // only from the first month it covers in full.
  const itemised = kept
    .filter((row) => isBankRow(row) || (row.import_batch_id && !isYnabTotal(row)))
    .map((row) => row.occurred_on)
    .sort();
  const firstItemised = itemised[0] ?? null;
  const ynabMonths = new Set(kept.filter(isYnabTotal).map((row) => row.occurred_on.slice(0, 7)));
  const startsMidMonth = firstItemised != null && Number(firstItemised.slice(8, 10)) > 3;
  const ynabCounts = (month: string) => {
    if (!ynabMonths.has(month)) return false;
    if (!firstItemised) return true;
    const firstMonth = firstItemised.slice(0, 7);
    return month < firstMonth || (month === firstMonth && startsMidMonth);
  };
  kept = drop(kept, (row) =>
    isYnabTotal(row) !== ynabCounts(row.occurred_on.slice(0, 7)) ? "overlap" : null,
  );

  const transfers = findTransfers(kept.filter((row) => !isYnabTotal(row)), accounts);
  kept = drop(kept, (row) => (transfers.has(row.id) ? "transfer" : null));

  const firstCounted = kept.map((row) => row.occurred_on).sort()[0];
  const partialFrom =
    startsMidMonth &&
    firstCounted?.slice(0, 7) === firstItemised.slice(0, 7) &&
    !ynabCounts(firstItemised.slice(0, 7))
      ? firstItemised
      : null;
  return { counted: kept, leftOut, partialFrom };
}
