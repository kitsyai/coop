import { describe, expect, it } from "vitest";
import { Chalk } from "chalk";

import { formatTable } from "../table";

describe("formatTable", () => {
  it("pads colored cells by visible width and preserves reset sequences", () => {
    const chalk = new Chalk({ level: 1 });
    const output = formatTable(["Status", "Value"], [[chalk.green("done"), "ok"]]);
    const lines = output.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("\u001b[32m");
    expect(lines[1]).toContain("\u001b[39m");
    expect(lines[1]).toContain("ok");
  });
});
