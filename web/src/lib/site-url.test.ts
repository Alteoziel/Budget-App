import assert from "node:assert/strict";
import { siteOrigin } from "@/lib/site-url";

for (const key of ["NEXT_PUBLIC_SITE_URL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"]) {
  delete process.env[key];
}
assert.equal(siteOrigin(), "");

process.env.VERCEL_URL = "app-abc123.vercel.app";
process.env.VERCEL_PROJECT_PRODUCTION_URL = "app.vercel.app";
process.env.VERCEL_ENV = "preview";
assert.equal(siteOrigin(), "https://app-abc123.vercel.app");
process.env.VERCEL_ENV = "production";
assert.equal(siteOrigin(), "https://app.vercel.app");
process.env.NEXT_PUBLIC_SITE_URL = "https://budget.example/";
assert.equal(siteOrigin(), "https://budget.example");

console.log("site-url.test.ts: ok");
