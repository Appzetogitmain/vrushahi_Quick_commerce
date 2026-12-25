const toCell = (value: unknown): string => {
  let text = String(value ?? "");
  // Spreadsheets run cells that start like a formula; plain phone numbers and amounts are fine
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d\s.]+$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (rows: unknown[][]): string => rows.map((row) => row.map(toCell).join(",")).join("\r\n");
