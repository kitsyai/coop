import type { Command } from "commander";

import { createGitHubWebhookServer } from "../integrations/github";
import { resolveRepoRoot } from "../utils/repo";

type GitHubWebhookOptions = {
  host?: string;
  port?: string;
  repo?: string;
  once?: boolean;
};

export function registerWebhookCommand(program: Command): void {
  const webhook = program.command("webhook").description("Run webhook receivers");

  webhook
    .command("github")
    .description("Run the local GitHub webhook receiver")
    .option("--host <host>", "Host to bind", "127.0.0.1")
    .option("--port <port>", "Port to bind", "8787")
    .option("--repo <path>", "Repository root", process.cwd())
    .option("--once", "Process a single request then exit")
    .action(async (options: GitHubWebhookOptions) => {
      const root = resolveRepoRoot(options.repo ?? process.cwd());
      const host = options.host ?? "127.0.0.1";
      const port = Number(options.port ?? "8787");
      if (!Number.isInteger(port) || port <= 0) {
        throw new Error(`Invalid --port value '${options.port ?? ""}'.`);
      }

      const server = createGitHubWebhookServer(root, {
        once: Boolean(options.once),
      });

      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve());
      });

      console.log(`GitHub webhook listening on http://${host}:${port}/github`);

      if (options.once) {
        await new Promise<void>((resolve, reject) => {
          server.once("close", () => resolve());
          server.once("error", reject);
        });
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const shutdown = () => {
          server.close((error) => {
            if (error) {
              reject(error);
              return;
            }
            resolve();
          });
        };
        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
      });
    });
}
