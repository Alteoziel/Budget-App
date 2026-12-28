import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { retryFetch } from "@/lib/supabase/retry-fetch";

const tooNew = () => Response.json({ code: "PGRST303", message: "JWT issued at future" }, { status: 401 });
const realFetch = globalThis.fetch;
let calls: Array<{ method?: string; body?: unknown; signal?: AbortSignal | null }> = [];
function answer(...responses: Array<() => Response>) {
  calls = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ method: init?.method, body: init?.body, signal: init?.signal });
    return responses[Math.min(calls.length, responses.length) - 1]!();
  }) as typeof fetch;
}

async function main() {
  const db = createClient("http://localhost:1", "key", { global: { fetch: retryFetch } });

  // A read gets through once the clocks agree.
  answer(tooNew, tooNew, () => Response.json([{ id: 1 }]));
  const read = await db.from("budgets").select("id");
  assert.deepEqual([read.error, read.data, calls.length], [null, [{ id: 1 }], 3]);
  // Without a signal, Next.js would hand a rendering page the first refusal again.
  assert.deepEqual(calls.map((call) => call.signal instanceof AbortSignal), [false, true, true]);

  // So does a save, sent again unchanged.
  answer(tooNew, () => new Response(null, { status: 201 }));
  const save = await db.from("budgets").insert({ name: "Home" });
  assert.equal(save.error, null);
  assert.deepEqual(calls.map((call) => [call.method, call.body]), Array(2).fill(["POST", '{"name":"Home"}']));

  // Older database servers word it differently.
  answer(() => Response.json({ code: "PGRST301", message: "JWTIssuedAtFuture" }, { status: 401 }), () => Response.json([]));
  assert.equal((await db.from("budgets").select("id")).error, null);

  // It gives up in the end, and the error still reads the same.
  answer(tooNew);
  const stuck = await db.from("budgets").select("id");
  assert.equal(stuck.error?.message, "JWT issued at future");
  assert.equal(calls.length, 4);

  // Nothing else is repeated, least of all a save.
  for (const other of [
    () => Response.json({ code: "PGRST301", message: "JWT expired" }, { status: 401 }),
    () => Response.json({ code: "PGRST303", message: "JWT expired" }, { status: 401 }),
    () => new Response("nope", { status: 401 }),
    () => Response.json({ code: "23505", message: "duplicate" }, { status: 409 }),
  ]) {
    answer(other);
    assert.ok((await db.from("budgets").insert({ name: "Home" })).error);
    assert.equal(calls.length, 1);
  }
  globalThis.fetch = realFetch;
  console.log("retry-fetch.test.ts: ok");
}

void main();
