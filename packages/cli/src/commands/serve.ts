import type { Command } from "commander";

import { createApiServer } from "../server/api";
import { resolveRepoRoot } from "../utils/repo";

type ServeOptions = {
  host?: string;
  port?: string;
  repo?: string;
};

export function registerServeCommand(program: Command): void {
  program
    .command("serve")
    .description("Start the read-only COOP API server")
    .option("--host <host>", "Host to bind", "127.0.0.1")
    .option("--port <port>", "Port to bind", "3847")
    .option("--repo <path>", "Repository root", process.cwd())
    .action(async (options: ServeOptions) => {
      const root = resolveRepoRoot(options.repo ?? process.cwd());
      const host = options.host ?? "127.0.0.1";
      const port = Number(options.port ?? "3847");
      if (!Number.isInteger(port) || port <= 0) {
        throw new Error(`Invalid --port value '${options.port ?? ""}'.`);
      }

      const server = createApiServer(root);
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve());
      });

      console.log(`COOP API listening on http://${host}:${port}`);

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
