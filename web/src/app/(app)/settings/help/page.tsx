import Link from "next/link";
import { FeedbackSettings } from "@/components/FeedbackSettings";
import { Panel, SettingsScreen } from "@/components/SettingsUi";

export default function HelpPage() {
  return (
    <SettingsScreen title="Help">
      <Panel title="Install on iPhone">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-700">
          <li>Open this site in Safari.</li>
          <li>Tap Share, then Add to Home Screen.</li>
        </ol>
        <p className="mt-2 text-sm text-ink-600">
          Without a connection you can still see your last balances and add transactions.{" "}
          <Link href="/offline" className="font-semibold text-moss-600">
            See the offline copy
          </Link>
        </p>
      </Panel>
      <Panel title="Send feedback">
        <FeedbackSettings />
      </Panel>
    </SettingsScreen>
  );
}
