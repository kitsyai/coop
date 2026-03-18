import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

import { readCoopSnapshot } from "./src/server/snapshot";

function coopDataPlugin(): Plugin {
  return {
    name: "coop-data-plugin",
    configureServer(server) {
      server.middlewares.use("/__coop/data", (_req, res) => {
        try {
          const repoRoot = process.env.COOP_REPO_ROOT ?? process.cwd();
          const snapshot = readCoopSnapshot(repoRoot);
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(snapshot));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ message }));
        }
      });
    }
  };
}

export default defineConfig({
  plugins: [react(), coopDataPlugin()],
  server: {
    host: process.env.COOP_UI_HOST ?? "127.0.0.1",
    port: Number(process.env.COOP_UI_PORT ?? "4173"),
    open: false
  },
  preview: {
    host: process.env.COOP_UI_HOST ?? "127.0.0.1",
    port: Number(process.env.COOP_UI_PORT ?? "4173")
  }
});
