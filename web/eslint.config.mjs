import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    // Loaded with `node --require`, so it has to be CommonJS.
    "perf/plaid-redirect.cjs",
    ".next/**", "node_modules/**", "out/**"]),
]);
