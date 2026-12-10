/**
 * Minimal CSV helpers for client-side exports (gradebook, rosters).
 *
 * Pure string utilities only — no DOM access — so the module stays safe to
 * import from either side of the app boundary.
 */

/** Escapes a single CSV field per RFC 4180 (quote fields containing
 * commas, quotes, or newlines; double embedded quotes). */
export function escapeCsvField(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Serializes rows into a CSV document (CRLF line endings per RFC 4180). */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return (
    rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n") + "\r\n"
  );
}

/** Triggers a browser download of the given CSV rows. Client-side only. */
export function downloadCsvFile(
  filename: string,
  rows: readonly (readonly string[])[],
): void {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
