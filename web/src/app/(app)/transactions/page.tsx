import type { Flash } from "@/components/screens/AccountsView";
import { TransactionsView } from "@/components/screens/TransactionsView";
import { getAllTransactionsRegister } from "@/lib/budget-data";
import { transactionsLimit } from "@/lib/transactions-limit";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Flash & { limit?: string; category?: string }>;
}) {
  const { limit, category, ...flash } = await searchParams;
  const register = await getAllTransactionsRegister(transactionsLimit(limit));

  return (
    <TransactionsView
      {...register}
      category={category}
      today={new Date().toISOString().slice(0, 10)}
      flash={flash}
    />
  );
}
