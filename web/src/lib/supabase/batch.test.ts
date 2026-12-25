import assert from "node:assert/strict";
import { chunk, fetchAllRows, mapWithLimit } from "@/lib/supabase/batch";

/** Behaves like PostgREST: never returns more than `cap` rows. */
function fakeTable(total: number, cap: number) {
  const requests: number[] = [];
  const build = (options?: { count: "exact" }) => ({
    order: () => ({
      range: async (from: number, to: number) => {
        requests.push(from);
        const size = Math.max(0, Math.min(to - from + 1, cap, total - from));
        return {
          data: Array.from({ length: size }, (_, i) => ({ id: from + i })),
          error: null,
          count: options ? total : null,
        };
      },
    }),
  });
  return { build, requests };
}

async function main() {
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);

  for (const [total, cap] of [[0, 1000], [999, 1000], [1000, 1000], [1001, 1000], [2400, 1000], [2400, 500]]) {
    const table = fakeTable(total!, cap!);
    const { data, error } = await fetchAllRows<{ id: number }>(table.build);
    assert.equal(error, null);
    assert.deepEqual(data.map((row) => row.id), Array.from({ length: total! }, (_, i) => i));
  }

  const small = fakeTable(10, 1000);
  await fetchAllRows(small.build);
  assert.equal(small.requests.length, 1);

  let active = 0;
  let peak = 0;
  const doubled = await mapWithLimit([1, 2, 3, 4, 5], 2, async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active -= 1;
    return n * 2;
  });
  assert.deepEqual(doubled, [2, 4, 6, 8, 10]);
  assert.equal(peak, 2);

  console.log("supabase/batch.test.ts: ok");
}

void main();
