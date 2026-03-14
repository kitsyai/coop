import { spawn } from "node:child_process";
import path from "node:path";

import type { CoopEvent } from "./events";

export interface HookRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function commandFor(hookPath: string): { command: string; args: string[] } {
  const ext = path.extname(hookPath).toLowerCase();
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
    return {
      command: process.execPath,
      args: [hookPath],
    };
  }
  return {
    command: hookPath,
    args: [],
  };
}

/**
 * Executes a hook script with JSON event payload piped to stdin.
 * [SPEC: Architecture v2.0 §14]
 */
export function run_hook(
  hookPath: string,
  event: CoopEvent,
  timeoutMs = 10_000,
): Promise<HookRunResult> {
  return new Promise((resolve) => {
    const payload = JSON.stringify(event);
    const runner = commandFor(hookPath);
    const child = spawn(runner.command, runner.args, {
      stdio: ["pipe", "pipe", "pipe"],
      shell: runner.command === hookPath,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const settle = (result: HookRunResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      settle({
        exitCode: null,
        stdout,
        stderr: `${stderr}${stderr ? "\n" : ""}Hook timed out after ${timeoutMs}ms.`,
        timedOut: true,
      });
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });

    child.on("error", (error: Error) => {
      clearTimeout(timeout);
      settle({
        exitCode: -1,
        stdout,
        stderr: `${stderr}${stderr ? "\n" : ""}${error.message}`,
        timedOut: false,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timeout);
      settle({
        exitCode: timedOut ? null : code,
        stdout,
        stderr,
        timedOut,
      });
    });

    child.stdin.write(payload, "utf8");
    child.stdin.end();
  });
}
