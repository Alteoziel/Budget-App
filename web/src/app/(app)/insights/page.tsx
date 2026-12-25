import { AppShell } from "@/components/AppShell";
import { InsightsExplorer } from "@/components/insights/InsightsExplorer";
import { getInsightsDataset } from "@/lib/insights/dataset";

export default async function InsightsPage() {
  const dataset = await getInsightsDataset();

  return (
    <AppShell title="Insights">
      <InsightsExplorer dataset={dataset} />
    </AppShell>
  );
}
