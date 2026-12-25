import { AppShell } from "@/components/AppShell";
import { InsightsView } from "@/components/insights/InsightsView";
import { getInsightsDataset } from "@/lib/insights/dataset";

export default async function InsightsPage() {
  const dataset = await getInsightsDataset();

  return (
    <AppShell title="Insights">
      <InsightsView dataset={dataset} />
    </AppShell>
  );
}
