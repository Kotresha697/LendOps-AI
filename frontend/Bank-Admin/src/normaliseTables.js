// Repair only separator rows. Preserve data cells, escaped pipes and fenced code.
export function normaliseTables(source) {
  const lines = source.split("\n");
  const cells = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/);
  let fence = "";
  return lines.map((line, i) => {
    const marker = line.trim().match(/^(\x60{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence)) fence = "";
      return line;
    }
    if (fence || !i || !lines[i+1] || !line.includes("|") || !/---/.test(line)) return line;
    const parts = cells(line);
    const columns = cells(lines[i-1]).length;
    const valid = parts.filter(part => /^\s*:?-+:?\s*$/.test(part)).length;
    if (columns < 2 || cells(lines[i+1]).length !== columns ||
        valid < 2 || valid < parts.length - 1 || (valid === parts.length && columns === valid)) return line;
    return "|" + " --- |".repeat(columns);
  }).join("\n");
}
