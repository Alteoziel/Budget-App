// Boots a throwaway copy of the whole stack: Postgres + PostgREST + fake auth + fake Plaid + the built app.
import { execFileSync, spawn } from "node:child_process";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStats, signJwt, startPlaid, startSupabase } from "./fakes.mjs";
import { buildHousehold, householdSql } from "./seed.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const PORTS = { pg: 55432, rest: 55433, supabase: 55434, plaid: 55435, app: 55436 };
const SECRET = "perf-lab-secret-that-is-only-used-for-fake-data";
const ENCRYPTION_KEY = "perf-lab-encryption-key";

export function labEnv() {
  return {
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PORTS.supabase}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "perf-lab-anon",
    SUPABASE_SECRET_KEY: signJwt({ role: "service_role", exp: 4_102_444_800 }, SECRET),
    BANK_TOKEN_ENCRYPTION_KEY: ENCRYPTION_KEY,
    APP_SECURITY_SECRET: "perf-lab-app-secret",
    CRON_SECRET: "perf-lab-cron",
    PLAID_CLIENT_ID: "lab", PLAID_SECRET: "lab", PLAID_ENV: "sandbox",
    PERF_PLAID_PORT: String(PORTS.plaid),
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

function encryptSecret(plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(ENCRYPTION_KEY).digest(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("hex")).join(":");
}

function pgBin(name) {
  const root = "/usr/lib/postgresql";
  const version = existsSync(root) ? readdirSync(root).sort((a, b) => b - a)[0] : null;
  return version ? path.join(root, version, "bin", name) : name;
}

async function waitFor(url, label, ok = (s) => s < 500) {
  for (let i = 0; i < 240; i += 1) {
    try { if (ok((await fetch(url, { redirect: "manual" })).status)) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${label} did not start`);
}

export async function startLab({ dbLatencyMs, plaidDelays, startApp = true, appDir = path.dirname(here) }) {
  const postgrest = process.env.POSTGREST_BIN || "postgrest";
  const dir = mkdtempSync(path.join(tmpdir(), "alte-perf-"));
  const children = [];
  // Postgres refuses to run as root; drop to the postgres user when needed.
  const asRoot = userInfo().uid === 0;
  const run = (cmd, args, opts = {}) => asRoot
    ? execFileSync("runuser", ["-u", "postgres", "--", cmd, ...args], opts)
    : execFileSync(cmd, args, opts);
  if (asRoot) execFileSync("chown", ["postgres", dir]);
  chmodSync(dir, 0o755);
  const data = path.join(dir, "pg");
  const stop = async () => {
    for (const child of children) child.kill("SIGTERM");
    try { run(pgBin("pg_ctl"), ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" }); } catch { /* already down */ }
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    run(pgBin("initdb"), ["-D", data, "-U", "postgres", "-A", "trust"], { stdio: "ignore" });
    run(pgBin("pg_ctl"), ["-D", data, "-w", "-l", path.join(data, "log"), "-o", `-p ${PORTS.pg} -k ${data} -c listen_addresses=127.0.0.1 -c fsync=off`, "start"], { stdio: "ignore" });
    const psql = (args, input) => execFileSync("psql", ["-h", "127.0.0.1", "-p", String(PORTS.pg), "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A", ...args], { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
    psql(["-f", path.join(here, "bootstrap.sql")]);
    const migrations = path.join(here, "../../supabase/migrations");
    for (const file of readdirSync(migrations).sort()) psql(["-f", path.join(migrations, file)]);
    const household = buildHousehold();
    const seed = () => {
      psql([], "truncate auth.users, public.budgets cascade;");
      psql([], householdSql(household, encryptSecret));
      psql([], "analyze;");
    };
    seed();

    const conf = path.join(dir, "postgrest.conf");
    writeFileSync(conf, [
      `db-uri = "postgres://authenticator:lab@127.0.0.1:${PORTS.pg}/postgres"`,
      'db-schemas = "public"', 'db-anon-role = "anon"', `jwt-secret = "${SECRET}"`,
      `server-port = ${PORTS.rest}`, "db-max-rows = 1000", "db-pool = 20", // 1000 = Supabase default
    ].join("\n"));
    const rest = spawn(postgrest, [conf], { stdio: "ignore" });
    rest.on("error", () => console.error("PostgREST not found. Install it or set POSTGREST_BIN (see perf/README.md)."));
    children.push(rest);
    await waitFor(`http://127.0.0.1:${PORTS.rest}/`, "PostgREST", (s) => s === 200);

    const stats = { db: createStats(), plaid: createStats() };
    const supabase = await startSupabase({ port: PORTS.supabase, restPort: PORTS.rest, latencyMs: dbLatencyMs, user: household.user, secret: SECRET, stats: stats.db });
    const plaid = await startPlaid({ port: PORTS.plaid, items: household.plaidItems, stats: stats.plaid, delays: plaidDelays });
    children.push({ kill: () => { supabase.server.close(); supabase.server.closeAllConnections(); plaid.close(); plaid.closeAllConnections(); } });

    const app = `http://localhost:${PORTS.app}`;
    if (startApp) {
      const child = spawn(process.execPath, [path.join(appDir, "node_modules/next/dist/bin/next"), "start", "-p", String(PORTS.app)], {
        cwd: appDir, stdio: process.env.PERF_VERBOSE ? "inherit" : "ignore",
        env: { ...process.env, ...labEnv(), NODE_OPTIONS: `--require ${path.join(here, "plaid-redirect.cjs")}` } });
      children.push(child);
      await waitFor(`${app}/login`, "App", (s) => s === 200);
    }
    const cookie = `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(supabase.session())).toString("base64url")}`;
    return { app, cookie, household, psql, seed, stats, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
