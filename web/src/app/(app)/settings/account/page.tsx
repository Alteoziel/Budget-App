import { PasskeySettings, type PasskeyRow } from "@/components/PasskeySettings";
import { ProfileSettings } from "@/components/ProfileSettings";
import { Panel, SettingsScreen } from "@/components/SettingsUi";
import { requireBudget } from "@/lib/budget-context";

async function listPasskeys(
  supabase: Awaited<ReturnType<typeof requireBudget>>["supabase"],
): Promise<{ list: PasskeyRow[]; error: string | null }> {
  try {
    const { data, error } = await supabase.auth.passkey.list();
    return error ? { list: [], error: error.message } : { list: data ?? [], error: null };
  } catch (error) {
    return { list: [], error: error instanceof Error ? error.message : "Could not load passkeys." };
  }
}

export default async function AccountSettingsPage() {
  const { supabase, user } = await requireBudget("viewer");
  const [passkeys, { data: profile }] = await Promise.all([
    listPasskeys(supabase),
    supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
  ]);

  return (
    <SettingsScreen title="Your account">
      <Panel>
        <ProfileSettings
          email={user.email ?? ""}
          displayName={profile?.display_name || user.user_metadata?.display_name || ""}
        />
      </Panel>
      <Panel title="Passkeys">
        <PasskeySettings initialPasskeys={passkeys.list} initialError={passkeys.error} />
      </Panel>
    </SettingsScreen>
  );
}
