import { describe, expect, it } from "vitest";
import { buildXlsx, xlsxParts } from "./xlsx-export";
import { readXlsxFirstSheet, readXlsxSheets, sheetRows } from "./xlsx-import";
import { COLUMNS, EXAMPLE_SHEET, billPayments, importKey, oldGoldValuePaise, lineMakingPaise, parseBillDate, parseBillRows, parseBillWorkbook, purchaseTotalPaise, saleTotalPaise, templateSheets } from "./bill-import";

const header = (kind: "sale" | "purchase") => COLUMNS[kind].map((c) => c.header);
/** The template's sample rows as a client would type them: same items, their own bill numbers (3001…, S-56). */
const RENUMBER: Record<string, string> = { "1001": "3001", "1002": "3002", "1003": "3003", "S-55": "S-56" };
const exampleRows = (kind: "sale" | "purchase") => templateSheets(kind)[1].rows.map((r) => r.map((c, i) => (i === 0 ? RENUMBER[String(c)] ?? String(c) : String(c ?? ""))));

/** A zip like Excel writes it: every part deflate-compressed. */
async function deflatedXlsx(parts: [string, string][]) {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of parts) {
    const data = enc.encode(text);
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const packed = new Uint8Array(await new Response(stream).arrayBuffer());
    const nameBytes = enc.encode(name);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, packed.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    const dir = new Uint8Array(46 + nameBytes.length);
    const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(10, 8, true);
    dv.setUint32(20, packed.length, true);
    dv.setUint32(24, data.length, true);
    dv.setUint16(28, nameBytes.length, true);
    dv.setUint32(42, offset, true);
    dir.set(nameBytes, 46);
    chunks.push(local, packed);
    central.push(dir);
    offset += local.length + packed.length;
  }
  const dirSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, parts.length, true);
  ev.setUint16(10, parts.length, true);
  ev.setUint32(12, dirSize, true);
  ev.setUint32(16, offset, true);
  return new Uint8Array(await new Blob([...chunks, ...central, end] as BlobPart[]).arrayBuffer());
}

describe("bill import template", () => {
  it("the downloaded template reads back: first sheet is the empty bills sheet with every header", async () => {
    for (const kind of ["sale", "purchase"] as const) {
      const rows = await readXlsxFirstSheet(buildXlsx(templateSheets(kind)));
      expect(rows).toEqual([header(kind)]);
      expect(parseBillRows(kind, rows).error).toMatch(/No bills found/);
    }
  });

  it("reads a compressed workbook (as Excel saves it), with shared strings and number cells", async () => {
    const sheets = [{ name: "Sales Bills", columns: header("sale").map((h) => ({ header: h })), rows: exampleRows("sale") }];
    const parts = xlsxParts(sheets);
    // Excel keeps text in sharedStrings.xml and numbers as plain values.
    const sheetPath = "xl/worksheets/sheet1.xml";
    const shared: string[] = [];
    const sheetXml = parts.find(([p]) => p === sheetPath)![1].replace(/<c r="([A-Z]+\d+)"( s="\d+")? t="inlineStr"><is><t[^>]*>([\s\S]*?)<\/t><\/is><\/c>/g, (_, ref, _s, text) => {
      if (/^\d+(\.\d+)?$/.test(text)) return `<c r="${ref}"><v>${text}</v></c>`;
      shared.push(text);
      return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
    });
    const sst = `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((t) => `<si><t>${t}</t></si>`).join("")}</sst>`;
    const bytes = await deflatedXlsx([...parts.filter(([p]) => p !== sheetPath), [sheetPath, sheetXml], ["xl/sharedStrings.xml", sst]]);
    const rows = await readXlsxFirstSheet(bytes);
    expect(rows[0]).toEqual(header("sale"));
    expect(rows[1].slice(0, 7)).toEqual(["3001", "24-11-2026", "Hulagappa", "9900000000", "", "1", "Gold Ring"]);
  });

  it("bills typed on the Example sheet are imported; the untouched sample rows are skipped", async () => {
    const sheets = templateSheets("sale");
    const mine = ["2001", "25-11-2026", "Ramesh", "", "", "3", "Gold Bangle", "Gold", "22K", "1", "12.000", "", "12500", "Fixed", "800", "", "", "", "", "3", "Cash", ""];
    // A sample row copied with only the customer changed is the client's own bill.
    const edited = sheets[1].rows[2].map((c, i) => (i === 2 ? "Lakshmi" : c));
    sheets[1].rows.push(mine, edited);
    const workbook = await readXlsxSheets(buildXlsx(sheets));
    expect(workbook.map((s) => s.name)).toEqual(["Sales Bills", EXAMPLE_SHEET, "How to fill"]);
    const parsed = parseBillWorkbook("sale", workbook);
    expect(parsed.error).toBeUndefined();
    expect(parsed.skippedExampleRows).toBe(4);
    expect(parsed.sheetsRead).toEqual([EXAMPLE_SHEET]);
    expect(parsed.bills.map((b) => [b.billNo, b.partyName, b.lines.length])).toEqual([["2001", "Ramesh", 1], ["1002", "Lakshmi", 1]]);
  });

  it("sample rows Excel re-saved (numbers and dates converted) are still recognised", () => {
    const resaved = templateSheets("sale")[1].rows.map((r) => r.map((c, i) => (i === 1 && c ? "46350" : /^\d+\.000$/.test(String(c)) ? String(Number(c)) : String(c ?? ""))));
    expect(parseBillWorkbook("sale", [{ name: "Sales Bills", rows: [header("sale"), ...resaved] }])).toMatchObject({ bills: [], skippedExampleRows: 4, error: expect.stringMatching(/No bills found.*never imported/) });
  });

  it("an empty template says where to type the bills; bills on both sheets are read", () => {
    expect(parseBillWorkbook("sale", [{ name: "Sales Bills", rows: [header("sale")] }, { name: EXAMPLE_SHEET, rows: [header("sale")] }]).error).toMatch(/Type your bills on the "Sales Bills" sheet/);
    const [a, b] = exampleRows("sale");
    const both = parseBillWorkbook("sale", [{ name: "Sales Bills", rows: [header("sale"), a] }, { name: EXAMPLE_SHEET, rows: [header("sale"), b] }]);
    expect(both.bills.map((x) => [x.billNo, x.lines.length])).toEqual([["3001", 2]]);
    expect(both.sheetsRead).toEqual(["Sales Bills", EXAMPLE_SHEET]);
  });

  it("keeps blank cells in place when a row skips columns", () => {
    const xml = `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="C1"><v>3</v></c></row><row r="3"><c r="B3"><v>7</v></c></row></sheetData>`;
    expect(sheetRows(xml, [])).toEqual([["a", "", "3"], [], ["", "7"]]);
  });
});

describe("parsing bills", () => {
  it("groups rows by Bill No; bill details come from the first row; Qty blank = 1", () => {
    const { bills, error } = parseBillRows("sale", [header("sale"), ...exampleRows("sale")]);
    expect(error).toBeUndefined();
    expect(bills.map((b) => [b.billNo, b.lines.length, b.errors])).toEqual([["3001", 2, []], ["3002", 1, []], ["3003", 1, []]]);
    const [first, second] = bills;
    expect(first).toMatchObject({ partyName: "Hulagappa", partyPhone: "9900000000", paymentMode: "cash", amountPaidPaise: undefined });
    expect(first.lines[0]).toMatchObject({ box: "1", item: "Gold Ring", metal: "gold", purity: "22K", pieces: 1, grossWeightMg: 5000, netWeightMg: 4800, ratePerGramPaise: 1_200_000, makingMode: "per_gram", makingValue: 50_000, gstBasisPoints: 300 });
    expect(first.lines[1]).toMatchObject({ pieces: 2, makingMode: "fixed", makingValue: 150_000, discountPaise: 20_000 });
    expect(second).toMatchObject({ paymentMode: "upi", amountPaidPaise: 200_000 });
    expect(second.lines[0]).toMatchObject({ pieces: 1, netWeightMg: 50_000, makingMode: "percent", makingValue: 1000 });
  });

  it("lists every problem with its row number", () => {
    const rows = [
      header("sale"),
      ["7", "31-02-2026", "", "", "", "1", "Ring", "Copper", "", "1.5", "0", "", "", "Weird", "", "", "", "", "", "", "Bitcoin", ""],
      ["", "", "X", "", "", "", "Chain", "", "", "", "5", "", "100", "", "", "", "", "", "", "", "", ""],
    ];
    const { bills } = parseBillRows("sale", rows);
    expect(bills[0].errors).toEqual([
      'Row 2: Date "31-02-2026" is not a date. Use DD-MM-YYYY.',
      "Row 2: Customer Name is blank.",
      'Row 2: Payment Mode "Bitcoin" is not one of Cash, UPI, Card, Cheque, Bank.',
      'Row 2: Metal "Copper" must be Gold or Silver.',
      "Row 2: Qty must be a whole number.",
      "Row 2: Gross Wt must be more than 0.",
      "Row 2: Enter the Rate per g (or a Price per piece).",
      'Row 2: Making Type "Weird" must be Fixed, Per gram or Percent.',
    ]);
    expect(bills[1].errors).toEqual(["Row 3: Bill No is blank."]);
  });

  it("finds columns by their short name too, in any order", () => {
    const { bills } = parseBillRows("purchase", [["Gross Wt", "Item Name", "Supplier Name", "Bill No", "Rate per g"], ["2", "Ring", "Ravi", "A1", "10000"]]);
    expect(bills[0]).toMatchObject({ billNo: "A1", partyName: "Ravi" });
    expect(bills[0].lines[0]).toMatchObject({ item: "Ring", grossWeightMg: 2000, ratePerGramPaise: 1_000_000 });
  });

  it("reports a missing required column", () => {
    expect(parseBillRows("sale", [["Bill No", "Item Name"]]).error).toBe('Column "Customer Name" is missing. Use the Sales template and keep its header row.');
  });

  it("reads dates as DD-MM-YYYY, D/M/YY, YYYY-MM-DD or an Excel day number", () => {
    const nov24 = new Date(2026, 10, 24).getTime();
    expect(parseBillDate("24-11-2026")).toBe(nov24);
    expect(parseBillDate("24/11/26")).toBe(nov24);
    expect(parseBillDate("2026-11-24")).toBe(nov24);
    expect(parseBillDate("46350")).toBe(nov24);
    expect(parseBillDate("hello")).toBeNull();
  });
});

describe("bill maths", () => {
  it("sale total: metal + making − discount, plus GST", () => {
    const { bills } = parseBillRows("sale", [header("sale"), ...exampleRows("sale")]);
    const [bill] = bills;
    // Ring: 4.8 g × ₹12,000 = ₹57,600 + making ₹500/g × 4.8 = ₹2,400 → ₹60,000.
    expect(lineMakingPaise(bill.lines[0])).toBe(240_000);
    // Chain: 10 g × ₹12,000 = ₹1,20,000 + ₹1,500 − ₹200 = ₹1,21,300.
    expect(saleTotalPaise(bill.lines, () => 0)).toBe(6_000_000 + 12_130_000);
    expect(saleTotalPaise(bill.lines, () => 300)).toBe(Math.round(6_000_000 * 1.03) + Math.round(12_130_000 * 1.03));
  });

  it("purchase total rounds off to the rupee, with GST on the whole bill", () => {
    const { bills } = parseBillRows("purchase", [header("purchase"), ...exampleRows("purchase")]);
    // 19.5 g × ₹11,500 + ₹800 = ₹2,25,050; 15 g × ₹11,500 = ₹1,72,500 → ₹3,97,550 + 3% = ₹4,09,476.50 → ₹4,09,477.
    expect(purchaseTotalPaise(bills[0].lines, 300)).toBe(40_947_700);
  });

  it("a sheet imported before the new columns keeps its import key, so uploading it again books nothing twice", () => {
    // Keys of these bills as worked out before Wastage %, Stone Charge and Old Gold were added.
    const before: Record<string, string> = { "sale:91001": "import:sale:91001:s7y14cmzji20", "sale:91002": "import:sale:91002:17vykxqzjpwnk", "purchase:9S-55": "import:purchase:9S-55:1f0zn6u1bpb508" };
    for (const kind of ["sale", "purchase"] as const) {
      // The old template: its columns only, sample rows renumbered 9…, the new sale sample 1003 left out.
      const oldHeader = COLUMNS[kind].filter((c) => !["wastage", "stoneCharge", "oldGoldWt", "oldGoldPurity", "oldGoldMelting", "oldGoldRate"].includes(c.key));
      const at = (h: string) => COLUMNS[kind].findIndex((c) => c.header === h);
      const rows = templateSheets(kind)[1].rows.filter((r) => r[0] !== "1003").map((r) => oldHeader.map((c, i) => (i === 0 ? "9" + String(r[0]) : String(r[at(c.header)] ?? ""))));
      for (const bill of parseBillRows(kind, [oldHeader.map((c) => c.header), ...rows], 0).bills) expect(importKey(kind, bill)).toBe(before[`${kind}:${bill.billNo}`]);
    }
  });

  it("wastage, stone charge and old gold: read from the sheet, in the total and the payment", () => {
    const [bangle] = parseBillRows("sale", [header("sale"), ...exampleRows("sale")]).bills.filter((b) => b.billNo === "3003");
    expect(bangle.lines[0]).toMatchObject({ wastageBasisPoints: 200, stoneChargePaise: 50_000 });
    expect(bangle.oldGold).toEqual({ grossWeightMg: 10_000, purity: "22K", meltingBasisPoints: 500, ratePerGramPaise: 1_150_000 });
    // 19.5 g × ₹12,000 = ₹2,34,000; wastage 2% ₹4,680; making 8% ₹18,720; stone ₹500 → ₹2,57,900 + GST 3% ₹7,737 = ₹2,65,637.
    const total = saleTotalPaise(bangle.lines, () => 300);
    expect(total).toBe(26_563_700);
    // Old gold 9.5 g × ₹11,500 = ₹1,09,250 counts as paid; cash is the rest.
    expect(oldGoldValuePaise(bangle)).toBe(10_925_000);
    expect(billPayments(bangle, total)).toEqual({ paid: 15_638_700, payments: [{ mode: "cash", amountPaise: 15_638_700 }] });
    // Some old gold columns typed, others missing: a clear message.
    const half = exampleRows("sale")[3].map((c, i) => (header("sale")[i] === "Old Gold Rate per g (₹)" ? "" : c));
    expect(parseBillRows("sale", [header("sale"), half]).bills[0].errors).toEqual(["Row 2: Old Gold Rate per g must be more than 0."]);
  });

  it("the import key changes only when the bill changes", () => {
    const parse = () => parseBillRows("sale", [header("sale"), ...exampleRows("sale")]).bills[0];
    const a = parse();
    expect(importKey("sale", a)).toBe(importKey("sale", parse()));
    const moved = { ...a, lines: a.lines.map((l) => ({ ...l, row: l.row + 5 })) };
    expect(importKey("sale", moved)).toBe(importKey("sale", a));
    expect(importKey("sale", { ...a, partyName: "Other" })).not.toBe(importKey("sale", a));
  });
});
