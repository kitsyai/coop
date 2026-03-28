const ANSI_PATTERN = /\u001B\[[0-9;]*m/g;

function visibleLength(value: string): number {
  return value.replace(ANSI_PATTERN, "").length;
}

function padEndAnsi(value: string, width: number): string {
  const visible = visibleLength(value);
  if (visible >= width) {
    return value;
  }
  return `${value}${" ".repeat(width - visible)}`;
}

export function formatTable(headers: string[], rows: string[][]): string {
  const table = [headers, ...rows];
  const widths: number[] = [];
  for (let col = 0; col < headers.length; col += 1) {
    let width = visibleLength(headers[col] ?? "");
    for (const row of table) {
      width = Math.max(width, visibleLength(row[col] ?? ""));
    }
    widths.push(width + 2);
  }

  return table
    .map((row) => row.map((cell, index) => padEndAnsi(cell ?? "", widths[index])).join("").trimEnd())
    .join("\n");
}
