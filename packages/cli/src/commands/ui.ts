import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawn, type ChildProcess } from "node:child_process";

import type { Command } from "commander";
import { IndexManager } from "@kitsy/coop-core";

import { ensureCoopInitialized, resolveProject, resolveRepoRoot } from "../utils/repo";

function findPackageRoot(entryPath: string): string {
  let current = path.dirname(entryPath);
  while (true) {
    if (fs.existsSync(path.join(current, "package.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error(`Unable to locate package root for ${entryPath}.`);
    }
    current = parent;
  }
}

function resolveUiPackageRoot(): string {
  const resolver = import.meta.resolve as ((specifier: string) => string) | undefined;
  if (!resolver) {
    throw new Error("Current Node runtime does not support import.meta.resolve for @kitsy/coop-ui.");
  }
  const entryUrl = resolver("@kitsy/coop-ui");
  return findPackageRoot(fileURLToPath(entryUrl));
}

function openBrowser(url: string): void {
  if (process.platform === "win32") {
    const child = spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
    child.unref();
    return;
  }
  if (process.platform === "darwin") {
    const child = spawn("open", [url], { detached: true, stdio: "ignore" });
    child.unref();
    return;
  }
  const child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
  child.unref();
}

function ensureIndex(repoRoot: string): void {
  const directory = ensureCoopInitialized(repoRoot);
  const manager = new IndexManager(directory);
  if (manager.is_stale() || !manager.load_indexed_graph()) {
    manager.build_full_index();
  }
}

function attachSignalForwarding(child: ChildProcess): void {
  const forward = (signal: NodeJS.Signals) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };
  process.once("SIGINT", () => forward("SIGINT"));
  process.once("SIGTERM", () => forward("SIGTERM"));
}

async function startUiServer(repoRoot: string, host: string, port: number, shouldOpen: boolean): Promise<void> {
  const project = resolveProject(repoRoot);
  ensureIndex(repoRoot);
  const uiRoot = resolveUiPackageRoot();
  const requireFromUi = createRequire(path.join(uiRoot, "package.json"));
  const vitePackageJson = requireFromUi.resolve("vite/package.json");
  const viteBin = path.join(path.dirname(vitePackageJson), "bin", "vite.js");
  const url = `http://${host}:${port}`;

  console.log(`COOP UI: ${url}`);

  const child = spawn(process.execPath, [viteBin, "--host", host, "--port", String(port)], {
    cwd: uiRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      COOP_REPO_ROOT: repoRoot,
      COOP_PROJECT_ID: project.id,
      COOP_UI_HOST: host,
      COOP_UI_PORT: String(port)
    }
  });
  attachSignalForwarding(child);

  if (shouldOpen) {
    setTimeout(() => {
      try {
        openBrowser(url);
      } catch {
        // best effort only
      }
    }, 1200);
  }

  await new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code && code !== 0) {
        reject(new Error(`UI server exited with code ${code}.`));
        return;
      }
      resolve();
    });
  });
}

/**
 * Registers the local read-only dashboard command.
 * [SPEC: Execution Plan 5.4]
 */
export function registerUiCommand(program: Command): void {
  program
    .command("ui")
    .description("Start the local COOP dashboard")
    .option("--host <host>", "Host to bind the UI server", "127.0.0.1")
    .option("--port <port>", "Port to bind the UI server", "4173")
    .option("--no-open", "Do not open the browser automatically")
    .action(async (options: { host?: string; port?: string; open?: boolean }) => {
      const root = resolveRepoRoot(process.cwd());
      const host = options.host ?? "127.0.0.1";
      const port = Number(options.port ?? "4173");
      if (!Number.isInteger(port) || port <= 0) {
        throw new Error(`Invalid port '${String(options.port)}'.`);
      }
      await startUiServer(root, host, port, options.open !== false);
    });
}
