import { defineConfig } from "vitest/config";

export default defineConfig({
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
