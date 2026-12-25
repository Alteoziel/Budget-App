import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DeleteAccountButton } from "@/components/DeleteAccountButton";
import { FlashError } from "@/components/FlashError";
import { Money } from "@/components/Money";
import { RegisterAccountMenu } from "@/components/RegisterAccountMenu";
import { RegisterTransactions } from "@/components/RegisterTransactions";
import { TransactionMatchSuggestions } from "@/components/TransactionMatchSuggestions";
import { getAccountRegister } from "@/lib/budget-data";

export default async function AccountRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { account, transactions, balanceCents, categories, accounts, matchSuggestions } =
    await getAccountRegister(id);
  if (!account) notFound();

  const today = new Date().toISOString().slice(0, 10);

  return (
    <AppShell title={account.name} subtitle={
        <Link href="/accounts" className="inline-flex min-h-9 items-center text-sm font-semibold text-moss-600">
          ← All accounts
        </Link>
      }>
      <FlashError message={query.error} />
      <FlashError message={query.notice} tone="success" />

      <div className="space-y-5">
        <RegisterAccountMenu
          key={query.notice || query.error || "menu"}
          accountId={account.id}
          balanceCents={balanceCents}
          categories={categories}
          today={today}
        />

        <section className="hero-panel animate-rise rounded-2xl px-4 py-4">
          <p className="text-sm font-semibold opacity-80">
            Balance
          </p>
          <p className="mt-1 font-display text-3xl font-bold">
            <Money cents={balanceCents} className="text-inherit" />
          </p>
        </section>

        <TransactionMatchSuggestions
          accountId={account.id}
          suggestions={matchSuggestions}
        />

        <section className="animate-rise-delay card-surface overflow-hidden rounded-2xl">
          <RegisterTransactions
            accountId={account.id}
            transactions={transactions}
            categories={categories}
            accounts={accounts}
          />
        </section>

        <details>
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-coral-600">
            Delete this account
          </summary>
          <DeleteAccountButton accountId={account.id} accountName={account.name} />
        </details>
      </div>
    </AppShell>
  );
}
