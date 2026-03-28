import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveCoopHome, resolveRepoRoot } from "../repo";

const tempRoots: string[] = [];

afterEach(() => {
  delete process.env.COOP_HOME;
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("repo utils", () => {
  it("resolves a parent .coop workspace even without .git", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-repo-utils-"));
    tempRoots.push(root);
    fs.mkdirSync(path.join(root, ".coop"), { recursive: true });
    const nested = path.join(root, "packages", "app", "src");
    fs.mkdirSync(nested, { recursive: true });

    expect(resolveRepoRoot(nested)).toBe(root);
  });

  it("uses COOP_HOME when configured", () => {
    const custom = path.join(os.tmpdir(), "coop-home-test");
    process.env.COOP_HOME = custom;

    expect(resolveCoopHome()).toBe(path.resolve(custom));
  });

  it("does not treat the global COOP home as a repo workspace root", () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "coop-global-home-"));
    const configuredCoopHome = path.join(fakeHome, ".coop");
    tempRoots.push(fakeHome);
    process.env.COOP_HOME = configuredCoopHome;
    fs.mkdirSync(configuredCoopHome, { recursive: true });

    const nested = path.join(fakeHome, "sandbox", "plain-folder");
    fs.mkdirSync(nested, { recursive: true });

    expect(resolveRepoRoot(nested)).toBe(path.resolve(nested));
  });
});
