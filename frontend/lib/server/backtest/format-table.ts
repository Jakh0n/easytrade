/** Shared plain-text table rendering for CLI reports. */

export function num(value: number, digits: number = 2): string {
  if (!Number.isFinite(value)) {
    return value > 0 ? "∞" : "—";
  }

  return value.toFixed(digits);
}

export function pad(
  value: string,
  width: number,
  align: "left" | "right",
): string {
  return align === "left" ? value.padEnd(width) : value.padStart(width);
}

export function renderTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? "").length)),
  );

  const line = (cells: string[]): string =>
    cells
      .map((cell, column) =>
        pad(cell, widths[column]!, column === 0 ? "left" : "right"),
      )
      .join("  ");

  return [
    line(headers),
    widths.map((width) => "─".repeat(width)).join("  "),
    ...rows.map(line),
  ].join("\n");
}

/** Aligned `label  value` pairs, used for single-column summaries. */
export function renderPairs(rows: Array<[string, string]>): string {
  const width = Math.max(...rows.map(([label]) => label.length));

  return rows
    .map(([label, value]) => `  ${pad(label, width, "left")}  ${value}`)
    .join("\n");
}
