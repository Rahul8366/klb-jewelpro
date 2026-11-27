/**
 * Reads the sheets of an Excel (.xlsx) file in the browser, with no library.
 *
 * An .xlsx file is a zip of XML files. Excel compresses them ("deflate"), which
 * the browser's DecompressionStream unpacks. Cells come back as text: numbers as
 * Excel stores them ("12.5"), dates as Excel day numbers ("46350") — see
 * `excelDayToDate`. A .csv file saved from the template works too (see bill-import).
 */

function u16(bytes: Uint8Array, at: number) {
  return bytes[at] | (bytes[at + 1] << 8);
}
function u32(bytes: Uint8Array, at: number) {
  return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Every file in a zip, by path (only the ones `want` accepts are unpacked). */
export async function unzip(bytes: Uint8Array, want: (path: string) => boolean): Promise<Map<string, string>> {
  // End of central directory: the last "PK\5\6" record.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (u32(bytes, i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("This is not an Excel (.xlsx) file.");
  const count = u16(bytes, end + 10);
  let at = u32(bytes, end + 16);
  const files = new Map<string, string>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(bytes, at) !== 0x02014b50) throw new Error("The Excel file is damaged.");
    const method = u16(bytes, at + 10);
    const compressedSize = u32(bytes, at + 20);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const localAt = u32(bytes, at + 42);
    const path = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (!want(path)) continue;
    const dataAt = localAt + 30 + u16(bytes, localAt + 26) + u16(bytes, localAt + 28);
    const raw = bytes.subarray(dataAt, dataAt + compressedSize);
    if (method !== 0 && method !== 8) throw new Error("The Excel file uses a format this app cannot read. Save it again from Excel.");
    files.set(path, decoder.decode(method === 8 ? await inflateRaw(raw) : raw));
  }
  return files;
}

function decodeXml(text: string) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** All the <t> text inside one XML fragment (a shared string or an inline string). */
function textOf(fragment: string) {
  let text = "";
  for (const m of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) text += m[1];
  return decodeXml(text);
}

/** Column letters → index: A → 0, Z → 25, AA → 26. */
function columnIndex(letters: string) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Parses sheet XML into rows of cell text (shared strings resolved). */
export function sheetRows(sheetXml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(/\br="(\d+)"/.exec(rowMatch[1])?.[1] ?? rows.length + 1);
    const row: string[] = [];
    for (const cell of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[1];
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const col = ref ? columnIndex(ref) : row.length;
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const body = cell[2] ?? "";
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let text = "";
      if (type === "s") text = sharedStrings[Number(value)] ?? "";
      else if (type === "inlineStr") text = textOf(body);
      else if (value !== undefined) text = decodeXml(value);
      while (row.length < col) row.push("");
      row[col] = text;
    }
    while (rows.length < rowNumber - 1) rows.push([]);
    rows[rowNumber - 1] = row;
  }
  return rows;
}

/** Every worksheet of an .xlsx file, in the workbook's tab order, as rows of cell text. */
export async function readXlsxSheets(bytes: Uint8Array): Promise<{ name: string; rows: string[][] }[]> {
  const files = await unzip(bytes, (path) => path === "xl/workbook.xml" || path === "xl/_rels/workbook.xml.rels" || path === "xl/sharedStrings.xml" || path.startsWith("xl/worksheets/sheet"));
  const workbook = files.get("xl/workbook.xml") ?? "";
  const rels = files.get("xl/_rels/workbook.xml.rels") ?? "";
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  // Relationship id → sheet file, e.g. rId1 → worksheets/sheet1.xml (attributes in any order).
  const targets = new Map<string, string>();
  for (const [tag] of rels.matchAll(/<Relationship\s[^>]*>/g)) {
    const id = /\sId="([^"]+)"/.exec(tag)?.[1];
    const target = /\sTarget="([^"]+)"/.exec(tag)?.[1];
    if (id && target) targets.set(id, target.replace(/^\/?xl\//, "").replace(/^\//, ""));
  }
  const sheets: { name: string; rows: string[][] }[] = [];
  for (const [tag] of workbook.matchAll(/<sheet\s[^>]*>/g)) {
    const id = /\sr:id="([^"]+)"/.exec(tag)?.[1];
    const name = decodeXml(/\sname="([^"]*)"/.exec(tag)?.[1] ?? "");
    const target = id ? targets.get(id) : undefined;
    const xml = target ? files.get(`xl/${target}`) : undefined;
    if (xml) sheets.push({ name, rows: sheetRows(xml, shared) });
  }
  if (sheets.length === 0) {
    const xml = files.get("xl/worksheets/sheet1.xml");
    if (xml) sheets.push({ name: "Sheet1", rows: sheetRows(xml, shared) });
  }
  if (sheets.length === 0) throw new Error("No sheet found in the Excel file.");
  return sheets;
}

/** First worksheet of an .xlsx file as rows of cell text. */
export async function readXlsxFirstSheet(bytes: Uint8Array): Promise<string[][]> {
  return (await readXlsxSheets(bytes))[0].rows;
}

/** Excel day number (1900 date system) → local date at midnight, in ms. */
export function excelDayToDate(day: number) {
  const utc = Date.UTC(1899, 11, 30) + Math.round(day) * 86_400_000;
  const d = new Date(utc);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
}
