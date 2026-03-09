import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CURRENT_SCHEMA_VERSION, read_schema_version, write_schema_version } from "../version";

function makeTempCoopDir(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-schema-"));
  const coopDir = path.join(root, ".coop");
  fs.mkdirSync(coopDir, { recursive: true });
  return coopDir;
}

describe("schema/version", () => {
  it("exposes current schema version constant", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
  });

  it("writes and reads schema version", () => {
    const coopDir = makeTempCoopDir();
    write_schema_version(coopDir, 2);
    expect(read_schema_version(coopDir)).toBe(2);
  });

  it("throws when schema-version file is missing", () => {
    const coopDir = makeTempCoopDir();
    expect(() => read_schema_version(coopDir)).toThrow(/Missing schema-version file/);
  });

  it("throws on invalid version content", () => {
    const coopDir = makeTempCoopDir();
    fs.writeFileSync(path.join(coopDir, "schema-version"), "invalid\n", "utf8");
    expect(() => read_schema_version(coopDir)).toThrow(/Invalid schema version/);
  });
});

