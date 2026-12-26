import { notFound } from "next/navigation";
import { AccountRegisterView } from "@/components/screens/AccountRegisterView";
import type { Flash } from "@/components/screens/AccountsView";
import { getAccountRegister } from "@/lib/budget-data";

export default async function AccountRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Flash>;
}) {
  const { id } = await params;
  const [flash, { account, ...register }] = await Promise.all([searchParams, getAccountRegister(id)]);
  if (!account) notFound();

  return (
    <AccountRegisterView
      account={account}
      {...register}
      today={new Date().toISOString().slice(0, 10)}
      flash={flash}
    />
  );
}
