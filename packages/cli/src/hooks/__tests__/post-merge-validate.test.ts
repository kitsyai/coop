import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { installPostMergeHook, runPostMergeValidate } from "../post-merge-validate";

describe("post-merge validate hook", () => {
  it("returns warning and succeeds when .coop is missing", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-post-merge-missing-"));
    try {
      const result = runPostMergeValidate(root);
      expect(result.ok).toBe(true);
      expect(result.warnings[0]).toContain("Skipped post-merge validation");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("installs post-merge hook script block when git hooks directory exists", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-post-merge-install-"));
    try {
      fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
      const install = installPostMergeHook(root);
      expect(install.installed).toBe(true);
      expect(fs.existsSync(install.hookPath)).toBe(true);

      const content = fs.readFileSync(install.hookPath, "utf8");
      expect(content).toContain("COOP_POST_MERGE_START");
      expect(content).toContain("coop hook post-merge");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
