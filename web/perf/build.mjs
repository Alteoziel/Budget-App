// Builds the app against the fake stack. Never deploy this build.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { labEnv } from "./lab.mjs";

const cwd = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { status } = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  cwd, stdio: "inherit", env: { ...process.env, ...labEnv() } });
process.exit(status ?? 1);
