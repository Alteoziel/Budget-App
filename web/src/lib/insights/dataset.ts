import { headers } from "next/headers";
import { cache } from "react";
import { requireBudget } from "@/lib/budget-context";
import { buildInsightsDataset } from "@/lib/insights/build";
import type { LedgerAccount, LedgerRow } from "@/lib/insights/clean";
import type { InsightsDataset } from "@/lib/insights/month";
import { currentIsoDate } from "@/lib/money";
import { fetchAllRows } from "@/lib/supabase/batch";
import { isIgnoredColumnMissing } from "@/lib/transactions-ignored";

const COLUMNS =
  "id,account_id,category_id,amount_cents,occurred_on,payee,memo,external_id,import_batch_id,created_at";

/** Today where the family is. The server's own clock is already on tomorrow by their evening. */
async function localToday(): Promise<string> {
  const timeZone = (await headers()).get("x-vercel-ip-timezone");
  if (!timeZone) return currentIsoDate();
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format();
  } catch {
    return currentIsoDate();
  }
}

export const getInsightsDataset = cache(async (): Promise<InsightsDataset> => {
  const { supabase, budget } = await requireBudget("viewer");
  const load = (columns: string) =>
    fetchAllRows<LedgerRow>((options) =>
      supabase
        .from("transactions")
        .select(columns, options)
        .eq("budget_id", budget.id)
        .returns<LedgerRow[]>(),
    );

  const [withIgnored, accounts, categories] = await Promise.all([
    load(`${COLUMNS},ignored`),
    // Everything, because older databases have no include_in_total column to ask for.
    supabase.from("accounts").select("*").eq("budget_id", budget.id).order("name"),
    supabase.from("categories").select("id,name").eq("budget_id", budget.id).order("name"),
  ]);
  const ledger =
    withIgnored.error && isIgnoredColumnMissing(withIgnored.error.message)
      ? await load(COLUMNS)
      : withIgnored;
  for (const result of [ledger, accounts, categories]) {
    if (result.error) throw new Error(result.error.message);
  }

  return buildInsightsDataset(
    ledger.data ?? [],
    (accounts.data ?? []) as LedgerAccount[],
    (categories.data ?? []) as Array<{ id: string; name: string }>,
    await localToday(),
  );
});
