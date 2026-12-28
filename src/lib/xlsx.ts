import { strFromU8, unzipSync } from "fflate";

export type SheetRow = { row: number; cells: string[] };

const columnIndex = (ref: string) => {
  let index = 0;
  for (const letter of ref.replace(/[^A-Z]/gi, "").toUpperCase())
    index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
};
const textOf = (node: Element) =>
  Array.from(node.getElementsByTagName("t"))
    .filter((t) => t.parentElement?.tagName !== "rPh")
    .map((t) => t.textContent ?? "")
    .join("");

/** Reads the first sheet of an .xlsx workbook in the browser as rows of cell texts; fully empty rows are dropped, row numbers are kept as in Excel. */
export function readSheet(bytes: Uint8Array): SheetRow[] {
  const files = unzipSync(bytes);
  const xml = (path: string) => {
    const file = files[path];
    return file ? new DOMParser().parseFromString(strFromU8(file), "application/xml") : null;
  };
  const sheetNumber = (path: string) => Number(/sheet(\d+)\.xml$/.exec(path)?.[1] ?? 0);
  const sheetPath = Object.keys(files)
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .sort((a, b) => sheetNumber(a) - sheetNumber(b))[0];
  const sheet = sheetPath ? xml(sheetPath) : null;
  if (!sheet) throw new Error("В файле нет листа с данными");
  const sharedDoc = xml("xl/sharedStrings.xml");
  const shared = sharedDoc ? Array.from(sharedDoc.getElementsByTagName("si")).map(textOf) : [];
  const rows: SheetRow[] = [];
  Array.from(sheet.getElementsByTagName("row")).forEach((rowNode, position) => {
    const cells: string[] = [];
    Array.from(rowNode.getElementsByTagName("c")).forEach((cell, cellPosition) => {
      const ref = cell.getAttribute("r");
      const index = ref ? columnIndex(ref) : cellPosition;
      const type = cell.getAttribute("t");
      const raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
      const value =
        type === "s" ? (shared[Number(raw)] ?? "") : type === "inlineStr" ? textOf(cell) : raw;
      if (index >= 0 && index < 200) cells[index] = value.trim();
    });
    const filled = Array.from({ length: cells.length }, (_, index) => cells[index] ?? "");
    if (filled.some((value) => value !== ""))
      rows.push({ row: Number(rowNode.getAttribute("r")) || position + 1, cells: filled });
  });
  return rows;
}
