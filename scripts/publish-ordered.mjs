#!/usr/bin/env node
import { spawnSync } from "node:child_process";

const packages = [
  "@kitsy/coop-core",
  "@kitsy/coop-docs",
  "@kitsy/coop-ai",
  "@kitsy/coop-ui",
  "@kitsy/coop-mcp",
  "@kitsy/coop",
];

const args = process.argv.slice(2);
const pnpmCmd = process.platform === "win32" ? "pnpm" : "pnpm";

for (const pkg of packages) {
  console.log(`\n[publish:ordered] Publishing ${pkg}`);
  const result = spawnSync(pnpmCmd, ["--filter", pkg, "publish", "--access", "public", ...args], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    console.error(`[publish:ordered] Failed to spawn pnpm for ${pkg}: ${result.error.message}`);
    process.exit(1);
  }

  if ((result.status ?? 1) !== 0) {
    process.exit(result.status ?? 1);
  }
}
