export function formatTable(headers: string[], rows: string[][]): string {
  const table = [headers, ...rows];
  const widths: number[] = [];
  for (let col = 0; col < headers.length; col += 1) {
    let width = headers[col].length;
    for (const row of table) {
      width = Math.max(width, (row[col] ?? "").length);
    }
    widths.push(width + 2);
  }

  return table
    .map((row) => row.map((cell, index) => (cell ?? "").padEnd(widths[index])).join("").trimEnd())
    .join("\n");
}
