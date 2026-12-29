// Runs Playwright with buyer address forwarding on, so the contract fake can require it.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const env = process.env.E2E_LIVE === "1" ? process.env : { ...process.env, ECOM_TRUSTED_PROXY_HOPS: "1" };
const run = spawnSync(process.execPath, [cli, "test", ...process.argv.slice(2)], { env, stdio: "inherit" });
if (run.error) console.error(run.error);
process.exit(run.status ?? 1);
