// Times the real bank sync code against the lab. Run by perf/bot.mjs, prints JSON.
import { forceSyncPlaidForBudget } from "@/lib/plaid/catch-up";

async function main() {
  const log = console.info;
  console.info = () => {};
  const started = performance.now();
  const result = await forceSyncPlaidForBudget(process.argv[2]!);
  console.info = log;
  console.log(JSON.stringify({ ms: Math.round(performance.now() - started), ...result }));
}
void main();
