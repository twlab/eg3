import { Unzip, UnzipInflate } from "fflate";

const limit = 8 * 1024 * 1024;
const workbook = "xl/workbook.xml";
const relationships = "xl/_rels/workbook.xml.rels";
const strings = "xl/sharedStrings.xml";
const tooLarge = "This worksheet is too large. Use at most 5,000 data rows, one header row and 100 columns.";
const invalid = "Could not read this workbook. Save it as an unencrypted .xlsx file or export CSV.";

// Inflate just the requested parts, in small increments. ZIP size fields
// alone are not sufficient to bound the actual decompressed output.
function parts(bytes: Uint8Array, paths: string[]) {
  const result = new Map<string, string>();
  let entries = 0;
  let problem = invalid;
  const zip = new Unzip(file => {
    if (++entries > 2048) throw new Error(invalid);
    if (!paths.includes(file.name)) return;
    if (result.has(file.name)) throw new Error(invalid);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks: string[] = [];
    let size = 0;
    file.ondata = (err, chunk, done) => {
      if (err) throw err;
      size += chunk.length;
      if (size > limit) {
        problem = "A workbook part exceeds 8 MiB after decompression. Export a smaller sheet as CSV.";
        throw new Error(problem);
      }
      chunks.push(decoder.decode(chunk, { stream: !done }));
      if (done) result.set(file.name, chunks.join(""));
    };
    file.start();
  });
  zip.register(UnzipInflate);
  try {
    for (let i = 0; i < bytes.length; i += 1024) {
      zip.push(bytes.subarray(i, i + 1024), i + 1024 >= bytes.length);
    }
  } catch {
    throw new Error(problem);
  }
  return result;
}

function xml(text: string | undefined, root: string) {
  if (!text || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) throw new Error(invalid);
  // Cap node count before constructing a DOM, even for very short XML tags.
  let tags = 0;
  for (let i = text.indexOf("<"); i >= 0; i = text.indexOf("<", i + 1)) {
    if (text[i + 1] !== "/" && ++tags > 350_000) throw new Error("This sheet is too complex. Export it as CSV.");
  }
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.documentElement?.localName !== root || doc.getElementsByTagNameNS("*", "parsererror").length) {
    throw new Error(invalid);
  }
  return doc.documentElement;
}

function elements(node: Element, tag: string) {
  return Array.from(node.getElementsByTagNameNS("*", tag));
}

// Inline and shared rich text may split a label across formatting runs.
function plainText(node: Element) {
  return elements(node, "t").filter(t => (t.parentNode as Element)?.localName !== "rPh").map(t => t.textContent).join("");
}

function value(cell: Element, shared: string[]) {
  const type = cell.getAttribute("t");
  const address = cell.getAttribute("r") || "in this worksheet";
  const raw = cell.getElementsByTagNameNS("*", "v")[0]?.textContent ?? "";
  // Read the cached result only. Never evaluate formulas or follow links.
  if ((cell.getElementsByTagNameNS("*", "f").length && !raw) || type === "e") {
    throw new Error("Cell " + address + " needs a saved value. Replace formulas or errors with plain values.");
  }
  if (type === "inlineStr") return plainText(cell);
  if (!raw) return "";
  if (type === "s") {
    if (!/^\d+$/.test(raw) || shared[Number(raw)] === undefined) throw new Error(invalid);
    return shared[Number(raw)];
  }
  if (type === "b") {
    if (!/^(true|false|1|0)$/i.test(raw)) throw new Error("Check the true or false value at " + address + ".");
    return /^(true|1)$/i.test(raw) ? "true" : "false";
  }
  return raw;
}

function matrix(sheet: Element, shared: string[]) {
  const rows: string[][] = [];
  let chars = 0;
  // Ignore the optional dimension, which can include an entire formatted
  // sheet. Check actual addresses before assigning to an array.
  const data = sheet.getElementsByTagNameNS("*", "sheetData")[0];
  if (!data) throw new Error(invalid);
  for (const row of elements(data, "row")) {
    const number = Number(row.getAttribute("r") || rows.length + 1);
    if (number > 5001) throw new Error(tooLarge);
    if (!Number.isInteger(number) || number <= rows.length) throw new Error(invalid);
    while (rows.length < number - 1) rows.push([]);
    const fields: string[] = [];
    for (const cell of elements(row, "c")) {
      const ref = cell.getAttribute("r");
      let col = fields.length;
      if (ref) {
        const match = /^([A-Z]{1,3})(\d+)$/.exec(ref);
        if (!match || Number(match[2]) !== number) throw new Error(invalid);
        let n = 0;
        for (const letter of match[1]) n = n * 26 + letter.charCodeAt(0) - 64;
        col = n - 1;
      }
      if (col >= 100) throw new Error(tooLarge);
      if (fields[col] !== undefined) throw new Error(invalid);
      const text = value(cell, shared);
      // A single large shared string may occur in many cells.
      chars += text.length;
      if (chars > limit) throw new Error("The worksheet contains too much text. Split it into smaller sheets.");
      fields[col] = text;
    }
    rows.push(fields);
  }
  const width = rows[0]?.length ?? 0;
  for (const row of rows) {
    for (let col = 0; col < Math.max(row.length, width); col++) row[col] ??= "";
  }
  return rows;
}

export async function readWorkbook(file: File) {
  if (file.size > limit) throw new Error("Choose an .xlsx file up to 8 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const manifest = parts(bytes, [workbook, relationships, strings]);
  const paths = new Map<string, string>();
  for (const rel of elements(xml(manifest.get(relationships), "Relationships"), "Relationship")) {
    if (!rel.getAttribute("Type")?.endsWith("/worksheet")) continue;
    const target = rel.getAttribute("Target") || "";
    if (rel.getAttribute("TargetMode") === "External" || /[:?#\\]|^\/\//.test(target)) throw new Error(invalid);
    // Excel writes relative targets. openpyxl also writes absolute ZIP paths.
    const path = new URL(target, "https://workbook.invalid/xl/workbook.xml").pathname.slice(1);
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) throw new Error(invalid);
    paths.set(rel.getAttribute("Id") || "", path);
  }
  const sheets: { name: string; path: string }[] = [];
  for (const sheet of elements(xml(manifest.get(workbook), "workbook"), "sheet")) {
    const id = Array.from(sheet.attributes).find(a => a.localName === "id")?.value;
    const path = id && paths.get(id);
    const name = sheet.getAttribute("name");
    if (name && path) sheets.push({ name, path });
  }
  if (!sheets.length) throw new Error("This workbook has no readable worksheets.");
  const shared = manifest.has(strings) ? elements(xml(manifest.get(strings), "sst"), "si").map(plainText) : [];
  return {
    names: sheets.map(sheet => sheet.name),
    async read(index: number) {
      const path = sheets[index]?.path;
      if (!path) throw new Error("Choose a worksheet.");
      return matrix(xml(parts(bytes, [path]).get(path), "worksheet"), shared);
    },
  };
}
