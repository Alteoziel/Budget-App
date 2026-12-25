#!/usr/bin/env node
/**
 * Response-time bot. Two modes:
 *
 *   npm run perf                       every screen, tap and bank sync, on a fake household
 *   npm run perf -- --url https://...  the public endpoints of a real deployment (read-only)
 *
 * Options: --runs 5  --db-latency 40  --out report  --no-browser  --enforce
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { labEnv, startLab } from "./lab.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { values: opts } = parseArgs({
  options: {
    url: { type: "string" }, runs: { type: "string", default: "5" },
    "db-latency": { type: "string", default: "40" }, out: { type: "string" },
    app: { type: "string", default: path.dirname(here) },
    "no-browser": { type: "boolean", default: false }, enforce: { type: "boolean", default: false },
  },
});
const runs = Math.max(1, Number(opts.runs));
// Assumed delays for one Plaid call. Change here if production logs show otherwise.
const PLAID_DELAYS = { "/transactions/sync": 400, "/accounts/get": 300, "/item/get": 200, "/transactions/refresh": 900 };
// Limits in ms, used by --enforce. Generous: they catch regressions, not noise.
const LIMITS = { page: 900, api: 900, tap: 1500, sync: 8000 };

const percentile = (list, p) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.ceil(list.length * p) - 1)];
const summarize = (kind, name, times, extra = {}) => ({
  kind, name, median: Math.round(percentile(times, 0.5)), slowest: Math.round(Math.max(...times)), ...extra });

async function timeFetch(url, init = {}) {
  const started = performance.now();
  const res = await fetch(url, { redirect: "manual", ...init });
  const bytes = (await res.arrayBuffer()).byteLength;
  return { ms: performance.now() - started, status: res.status, bytes };
}

async function probe(kind, name, url, init, stats, wantStatus = 200) {
  await timeFetch(url, init); // warm-up, not counted
  const times = [];
  let last;
  stats?.reset();
  for (let i = 0; i < runs; i += 1) {
    last = await timeFetch(url, init);
    if (last.status !== wantStatus) throw new Error(`${name}: expected ${wantStatus}, got ${last.status}`);
    times.push(last.ms);
  }
  const db = stats?.read();
  return summarize(kind, name, times, { kb: Math.round(last.bytes / 1024),
    ...(db ? { dbCalls: Math.round(db.calls / runs), dbSteps: Math.round(db.steps / runs) } : {}) });
}

async function liveMode(base) {
  const rows = [];
  for (const [name, route] of [["Sign-in page", "/login"], ["App start file", "/boot.html"], ["Service worker", "/sw.js"], ["App manifest", "/manifest.webmanifest"]]) {
    rows.push(await probe("page", name, new URL(route, base).href));
  }
  return rows;
}

function syncOnce(lab, appDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--require", path.join(here, "plaid-redirect.cjs"), path.join(appDir, "node_modules/tsx/dist/cli.mjs"), "--tsconfig", path.join(appDir, "tsconfig.json"), path.join(appDir, "perf/sync-bench.ts"), lab.household.budgetId],
      { cwd: appDir, env: { ...process.env, ...labEnv(), NODE_OPTIONS: `--require ${path.join(here, "plaid-redirect.cjs")}` } });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", () => {
      try { resolve(JSON.parse(out.trim().split("\n").at(-1))); } catch { reject(new Error(`sync failed: ${err || out}`)); }
    });
  });
}

async function syncMode(lab, appDir) {
  lab.seed(); // forget the sync the browser run recorded
  const rows = [];
  const measure = async (name) => {
    lab.stats.db.reset(); lab.stats.plaid.reset();
    const r = await syncOnce(lab, appDir);
    if (r.skipped || r.errors?.length) throw new Error(`${name}: ${r.reason || r.errors}`);
    rows.push(summarize("sync", name, [r.ms], { dbCalls: lab.stats.db.read().calls, plaidCalls: lab.stats.plaid.read().calls, inserted: r.inserted }));
  };
  await measure("Bank sync on open, new purchases");
  lab.psql([], "delete from public.sync_runs;");
  await measure("Bank sync on open, nothing new");
  lab.psql([], "delete from public.sync_runs; delete from public.transactions where external_id like 'plaid:%'; update public.plaid_items set sync_cursor = null;");
  await measure("First sync after linking (full history)");
  lab.seed();
  return rows;
}

async function browserMode(lab) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const [name, value] = lab.cookie.split(/=(.*)/s);
    await context.addCookies([{ name, value, url: lab.app }]);
    // Keep bank sync out of the tap timings; it is measured on its own.
    lab.psql([], `insert into public.sync_runs (budget_id, source, finished_at) values ('${lab.household.budgetId}', 'manual', now());`);
    const page = await context.newPage();
    const rows = [];
    const time = async (label, act) => {
      const times = [];
      for (let i = 0; i < Math.min(runs, 3); i += 1) times.push(await act(i));
      rows.push(summarize("tap", label, times));
    };
    await time("Open app until budget is visible", async () => {
      const started = performance.now();
      await page.goto(`${lab.app}/budget`, { waitUntil: "commit" });
      await page.getByText("Groceries").first().waitFor();
      return performance.now() - started;
    });
    const tab = (href) => page.locator(`nav[aria-label="Primary"] a[href="${href}"]:visible`);
    for (const [label, href, title] of [["Accounts", "/accounts", "Accounts"], ["Transactions", "/transactions", "Transactions"], ["Insights", "/insights", "Insights"], ["Settings", "/settings", "Settings"]]) {
      await time(`Tap ${label}`, async () => {
        await page.goto(`${lab.app}/budget`);
        await page.waitForTimeout(2500); // long enough to look at the screen first
        const started = performance.now();
        await tab(href).tap().catch(() => tab(href).click());
        await page.getByRole("heading", { level: 1, name: title }).waitFor();
        return performance.now() - started;
      });
    }
    return rows;
  } finally {
    await browser.close();
  }
}

async function labMode() {
  const lab = await startLab({ dbLatencyMs: Number(opts["db-latency"]), plaidDelays: PLAID_DELAYS, appDir: path.resolve(opts.app) });
  try {
    const init = { headers: { cookie: lab.cookie } };
    const account = lab.psql([], "select id from public.accounts order by sort_order limit 1;").trim();
    const rows = [];
    for (const [name, route] of [["Budget", "/budget"], ["Accounts", "/accounts"], ["One account", `/accounts/${account}`], ["Transactions", "/transactions"], ["Insights", "/insights"], ["Settings", "/settings"]]) {
      rows.push(await probe("page", name, lab.app + route, init, lab.stats.db));
    }
    rows.push(await probe("api", "Offline copy", `${lab.app}/api/offline/snapshot`, init, lab.stats.db));
    if (!opts["no-browser"]) rows.push(...(await browserMode(lab)));
    rows.push(...(await syncMode(lab, path.resolve(opts.app))));
    return rows;
  } finally {
    await lab.stop();
  }
}

function markdown(rows) {
  const n = (v) => (v == null ? "" : String(v));
  const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);
  return ["| What | Typical | Slowest | DB calls | DB waits in a row | Limit |", "|---|--:|--:|--:|--:|--:|",
    ...rows.map((r) => `| ${r.name} | ${ms(r.median)} | ${ms(r.slowest)} | ${n(r.dbCalls)} | ${n(r.dbSteps)} | ${r.median > LIMITS[r.kind] ? "**over** " : ""}${ms(LIMITS[r.kind])} |`)].join("\n");
}

const rows = opts.url ? await liveMode(opts.url) : await labMode();
const report = markdown(rows);
console.log(report);
if (opts.out) {
  mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
  writeFileSync(`${opts.out}.json`, JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
  writeFileSync(`${opts.out}.md`, `${report}\n`);
}
const over = rows.filter((r) => r.median > LIMITS[r.kind]);
if (opts.enforce && over.length) {
  console.error(`Too slow: ${over.map((r) => r.name).join(", ")}`);
  process.exitCode = 1;
}
