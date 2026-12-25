// Fake Supabase gateway (auth + REST proxy) and fake Plaid API, with realistic delays.
import { createHmac } from "node:crypto";
import http from "node:http";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

export function signJwt(claims, secret) {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    exp: Math.floor(Date.now() / 1000) + 86_400,
    ...claims,
  })}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function listen(handler, port) {
  const server = http.createServer((req, res) => {
    handler(req, res).catch((error) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ message: String(error) }));
    });
  });
  server.keepAliveTimeout = 60_000;
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

/** Counts calls and the longest chain of calls that had to wait for each other. */
export function createStats() {
  let calls = 0;
  let steps = 0;
  let active = 0;
  return {
    reset() { calls = 0; steps = 0; },
    read: () => ({ calls, steps }),
    start() { calls += 1; if (active === 0) steps += 1; active += 1; },
    end() { active -= 1; },
  };
}

export async function startSupabase({ port, restPort, latencyMs, user, secret, stats }) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
  const userJson = () => ({
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    last_sign_in_at: new Date(Date.now() - 60_000).toISOString(),
    created_at: "2026-01-01T00:00:00Z",
    app_metadata: {},
    user_metadata: { display_name: "Sam" },
  });
  const session = () => ({
    access_token: signJwt({ sub: user.id, role: "authenticated", aud: "authenticated" }, secret),
    refresh_token: "lab-refresh",
    token_type: "bearer",
    expires_in: 86_400,
    expires_at: Math.floor(Date.now() / 1000) + 86_400,
    user: userJson(),
  });
  const server = await listen(async (req, res) => {
    stats.start();
    try {
      const body = await readBody(req);
      await sleep(latencyMs);
      if (req.url.startsWith("/rest/v1")) {
        await new Promise((resolve, reject) => {
          const upstream = http.request(
            { host: "127.0.0.1", port: restPort, method: req.method, agent,
              path: req.url.replace("/rest/v1", "") || "/",
              headers: { ...req.headers, host: "127.0.0.1" } },
            (up) => {
              res.writeHead(up.statusCode, up.headers);
              up.pipe(res);
              up.on("end", resolve);
            },
          );
          upstream.on("error", reject);
          upstream.end(body);
        });
        return;
      }
      res.setHeader("content-type", "application/json");
      if (req.url.startsWith("/auth/v1/token")) return void res.end(JSON.stringify(session()));
      if (req.url.startsWith("/auth/v1/user")) return void res.end(JSON.stringify(userJson()));
      if (req.url.startsWith("/auth/v1/passkeys")) return void res.end("[]");
      res.end("{}");
    } finally {
      stats.end();
    }
  }, port);
  return { server, session };
}

export async function startPlaid({ port, items, stats, delays }) {
  // items: { [access_token]: { accounts, transactions } }
  return listen(async (req, res) => {
    stats.start();
    try {
      const body = JSON.parse((await readBody(req)).toString() || "{}");
      const item = items[body.access_token];
      await sleep(delays[req.url] ?? 250);
      res.setHeader("content-type", "application/json");
      if (!item) {
        res.statusCode = 400;
        return void res.end(JSON.stringify({ error_code: "INVALID_ACCESS_TOKEN", error_message: "unknown" }));
      }
      if (req.url === "/transactions/sync") {
        const from = body.cursor ? Number(body.cursor) : 0;
        const count = Math.min(body.count ?? 100, 500);
        const added = item.transactions.slice(from, from + count);
        const next = from + added.length;
        return void res.end(JSON.stringify({
          added, modified: [], removed: [], accounts: [],
          next_cursor: String(next), has_more: next < item.transactions.length, request_id: "lab",
        }));
      }
      if (req.url === "/accounts/get") {
        return void res.end(JSON.stringify({ accounts: item.accounts, item: {}, request_id: "lab" }));
      }
      if (req.url === "/item/get") {
        return void res.end(JSON.stringify({ item: { webhook: "" }, status: { transactions: {
          last_successful_update: new Date().toISOString() } }, request_id: "lab" }));
      }
      res.end(JSON.stringify({ request_id: "lab" }));
    } finally {
      stats.end();
    }
  }, port);
}
