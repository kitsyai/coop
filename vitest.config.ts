import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@kitsy/coop-core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@kitsy/coop-ai": fileURLToPath(new URL("./packages/ai/src/index.ts", import.meta.url)),
    },
  },
  test: {
    include: ["packages/**/src/**/__tests__/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["packages/core/src/**/*.ts", "packages/cli/src/**/*.ts", "packages/ai/src/**/*.ts"],
      exclude: [
        "**/__tests__/**",
        "**/*.d.ts",
        "**/node_modules/**",
        "**/dist/**",
        "**/coverage/**",
        "**/.turbo/**",
        "packages/cli/bin/**",
        "packages/ai/src/**/index.ts",
        "packages/core/src/**/index.ts",
        "packages/core/src/**/types.ts",
      ],
    },
  },
});
