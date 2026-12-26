import { AccountsView, type Flash } from "@/components/screens/AccountsView";
import { getAccountsWithBalances } from "@/lib/budget-data";

export const dynamic = "force-dynamic";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Flash> }) {
  const [flash, accounts] = await Promise.all([searchParams, getAccountsWithBalances()]);
  return <AccountsView accounts={accounts} flash={flash} />;
}
