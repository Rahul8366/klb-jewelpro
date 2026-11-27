/**
 * Bulk bill import from an Excel template: sales and purchase invoices, for
 * Retail (Daily Sales) and GST companies alike.
 *
 * One sheet row = one item line. Rows with the same Bill No become one bill;
 * bill-level details (date, party, payment) are read from the bill's first row.
 * This file is pure (no Convex calls) so the parsing and the bill maths can be
 * tested; the import dialog turns each parsed bill into the same
 * `sales.create` / `purchases.create` call the bill screens make.
 */
import { parseCsv } from "./csv-import";
import { excelDayToDate } from "./xlsx-import";
import type { XlsxSheet } from "./xlsx-export";
import { basisPointsOf, computeOldGoldExchange, computePurchaseLine, computeSaleLine, gramsToMg, makingChargeFor, metalValuePaise, type MakingChargeMode } from "./jewelry-calc";
import { percentToBasisPoints, rupeesToPaise } from "./money";

export type BillKind = "sale" | "purchase";
export type Metal = "gold" | "silver";
export type PaymentMode = "cash" | "upi" | "card" | "cheque" | "bank_transfer";

type ColumnKey =
  | "billNo" | "date" | "party" | "phone" | "gstBill" | "box" | "item" | "metal" | "purity" | "qty"
  | "gross" | "net" | "rate" | "makingType" | "making" | "price" | "discount" | "gst" | "paymentMode" | "paid"
  | "wastage" | "stoneCharge" | "oldGoldWt" | "oldGoldPurity" | "oldGoldMelting" | "oldGoldRate";

type Column = { key: ColumnKey; header: string; width: number; help: string };

const COMMON_HEAD: Column[] = [
  { key: "billNo", header: "Bill No", width: 10, help: "Required. Rows with the same Bill No are one bill (one row per item)." },
  { key: "date", header: "Date (DD-MM-YYYY)", width: 16, help: "Bill date. Blank = today." },
];
const ITEM_COLUMNS: Column[] = [
  { key: "box", header: "Box No", width: 9, help: "Box the item comes from (sales) or goes into (purchases). Required in a Retail company. GST company: blank = loose item stock." },
  { key: "item", header: "Item Name", width: 22, help: "Required. The description printed on the bill. GST loose lines must match an item in the Item List (name or item code)." },
  { key: "metal", header: "Metal (Gold/Silver)", width: 12, help: "Optional: taken from the box or the purity when blank." },
  { key: "purity", header: "Purity (22K, 24K…)", width: 12, help: "As named under Settings → Purities, e.g. 22K, 24K, 916, 925." },
  { key: "qty", header: "Qty", width: 6, help: "Pieces. Blank = 1." },
  { key: "gross", header: "Gross Wt (g)", width: 11, help: "Required. Grams, e.g. 5.250." },
  { key: "net", header: "Net Wt (g)", width: 11, help: "Grams. Blank = same as gross weight." },
  { key: "rate", header: "Rate per g (₹)", width: 12, help: "Rate per gram. Needed unless Price per piece is given." },
  { key: "makingType", header: "Making Type (Fixed/Per gram/Percent)", width: 16, help: "Fixed = ₹ for the line, Per gram = ₹ per gram of net weight, Percent = % of the metal value. Blank = Fixed." },
  { key: "making", header: "Making Charge", width: 11, help: "Number for the Making Type. Blank = 0." },
  { key: "price", header: "Price per piece (₹)", width: 12, help: "Optional fixed price per piece instead of weight × rate." },
  { key: "discount", header: "Discount (₹)", width: 10, help: "Optional discount on this line, in ₹." },
];
const PAYMENT_COLUMNS: Column[] = [
  { key: "paymentMode", header: "Payment Mode (Cash/UPI/Card/Cheque/Bank)", width: 14, help: "Bill's first row. Blank = Cash." },
  { key: "paid", header: "Amount Paid (₹)", width: 12, help: "Bill's first row. Blank = paid in full. 0 = nothing paid (full amount due)." },
];

/** Sales only, after Making Charge: as on the bill screen. */
const SALE_LINE_EXTRAS: Column[] = [
  { key: "wastage", header: "Wastage %", width: 9, help: "Optional wastage percent on the line's weight, e.g. 2. Blank = 0." },
  { key: "stoneCharge", header: "Stone Charge (₹)", width: 11, help: "Optional stone charge for the line, in ₹. Blank = 0." },
];
/** Sales only, bill's first row: old gold taken from the customer, counted as part of the payment. */
const OLD_GOLD_COLUMNS: Column[] = [
  { key: "oldGoldWt", header: "Old Gold Wt (g)", width: 11, help: "Bill's first row. Old gold taken from the customer, gross grams. Blank = no old gold." },
  { key: "oldGoldPurity", header: "Old Gold Purity", width: 11, help: "Bill's first row. As named under Settings → Purities, e.g. 22K. Blank = 22K gold." },
  { key: "oldGoldMelting", header: "Old Gold Melting %", width: 11, help: "Bill's first row. Melting loss percent taken off the old gold weight, e.g. 5. Blank = 0." },
  { key: "oldGoldRate", header: "Old Gold Rate per g (₹)", width: 12, help: "Bill's first row. Rate per gram paid for the old gold. Its value counts as paid; Amount Paid blank = the rest paid in full." },
];

export const COLUMNS: Record<BillKind, Column[]> = {
  sale: [
    ...COMMON_HEAD,
    { key: "party", header: "Customer Name", width: 20, help: "Required (bill's first row). An existing customer is matched by phone, then name; otherwise a new one is added." },
    { key: "phone", header: "Customer Phone", width: 13, help: "Optional." },
    { key: "gstBill", header: "GST Bill (Yes/No)", width: 10, help: "Only for a GST + Retail company. GST company = always Yes, Retail company = always No." },
    ...ITEM_COLUMNS.flatMap((c) => (c.key === "making" ? [c, ...SALE_LINE_EXTRAS] : [c])),
    { key: "gst", header: "GST %", width: 7, help: "GST bills: the line's GST rate, e.g. 3. Blank = the first tax rate in Settings." },
    ...PAYMENT_COLUMNS,
    ...OLD_GOLD_COLUMNS,
  ],
  purchase: [
    ...COMMON_HEAD,
    { key: "party", header: "Supplier Name", width: 20, help: "Required (bill's first row). An existing supplier is matched by phone, then name; otherwise a new one is added." },
    { key: "phone", header: "Supplier Phone", width: 13, help: "Optional." },
    ...ITEM_COLUMNS,
    { key: "gst", header: "GST %", width: 7, help: "GST company: GST on the whole bill (bill's first row), e.g. 3. Retail company: ignored." },
    ...PAYMENT_COLUMNS,
  ],
};

const EXAMPLE: Record<BillKind, string[][]> = {
  sale: [
    ["1001", "24-11-2026", "Hulagappa", "9900000000", "", "1", "Gold Ring", "Gold", "22K", "1", "5.000", "4.800", "12000", "Per gram", "500", "", "", "", "", "3", "Cash", "", "", "", "", ""],
    ["1001", "", "", "", "", "2", "Gold Chain", "Gold", "22K", "2", "10.000", "10.000", "12000", "Fixed", "1500", "", "", "", "200", "3", "", "", "", "", "", ""],
    ["1002", "24-11-2026", "Asha", "", "", "5", "Silver Anklet", "Silver", "925", "", "50.000", "", "95", "Percent", "10", "", "", "", "", "3", "UPI", "2000", "", "", "", ""],
    // Wastage 2%, stone charge ₹500, and 10 g of old 22K gold (5% melting) at ₹11,500/g taken in exchange.
    ["1003", "24-11-2026", "Ravi", "", "", "1", "Gold Bangle", "Gold", "22K", "1", "20.000", "19.500", "12000", "Percent", "8", "2", "500", "", "", "3", "Cash", "", "10.000", "22K", "5", "11500"],
  ],
  purchase: [
    ["S-55", "24-11-2026", "Wholesaler", "9800000000", "1", "Gold Ring", "Gold", "22K", "4", "20.000", "19.500", "11500", "Fixed", "800", "", "", "3", "Bank", "0"],
    ["S-55", "", "", "", "2", "Gold Chain", "Gold", "22K", "1", "15.000", "15.000", "11500", "", "", "", "", "", "", ""],
  ],
};

const TITLE: Record<BillKind, string> = { sale: "Sales Bills", purchase: "Purchase Bills" };
export const EXAMPLE_SHEET = "Example (only to see)";
const HELP_SHEET = "How to fill";

/** The template workbook: an empty bills sheet (filled and uploaded), a filled example, and the help. */
export function templateSheets(kind: BillKind): XlsxSheet[] {
  const columns = COLUMNS[kind].map((c) => ({ header: c.header, width: c.width }));
  return [
    { name: TITLE[kind], columns, rows: [] },
    { name: EXAMPLE_SHEET, columns, rows: EXAMPLE[kind].map((row) => [...row]) },
    {
      name: HELP_SHEET,
      columns: [{ header: "Column", width: 34 }, { header: "What to enter", width: 110 }],
      rows: [
        ["", `Type your bills on the "${TITLE[kind]}" sheet, under the header row. One row per item; repeat the Bill No for every item of the same bill.`],
        ["", "The Example sheet only shows how; its sample bills (1001, 1002 / S-55) are never imported. Bills typed on the Example sheet are read too."],
        ["", "Bill details (date, party, payment) are read from the first row of each bill."],
        ["", "Stock moves exactly as when the bill is entered by hand. Bills already imported from the same file are skipped if you upload it again."],
        ...COLUMNS[kind].map((c) => [c.header, c.help]),
      ],
    },
  ];
}

/** Header text → column key (case, spaces and brackets don't matter; the short name alone works too). */
function headerKey(kind: BillKind, header: string): ColumnKey | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9%]/g, "");
  const h = norm(header);
  if (!h) return undefined;
  return COLUMNS[kind].find((c) => norm(c.header) === h)?.key;
}

export type ParsedLine = {
  row: number; // sheet row number, for messages
  box: string;
  item: string;
  metal?: Metal;
  purity: string;
  pieces: number;
  grossWeightMg: number;
  netWeightMg: number;
  ratePerGramPaise: number;
  makingMode: MakingChargeMode;
  /** Paise for fixed / per gram, basis points for percent. */
  makingValue: number;
  unitPricePaise: number;
  discountPaise: number;
  /** GST basis points typed for the line; undefined = default rate. */
  gstBasisPoints?: number;
  /** Sales: wastage on the line (basis points) and stone charge (paise); 0 when blank. */
  wastageBasisPoints: number;
  stoneChargePaise: number;
};

export type ParsedOldGold = { grossWeightMg: number; purity: string; meltingBasisPoints: number; ratePerGramPaise: number };

export type ParsedBill = {
  billNo: string;
  firstRow: number;
  billDate: number;
  partyName: string;
  partyPhone: string;
  /** Sales in a GST + Retail company: undefined = company default. */
  gstBill?: boolean;
  paymentMode: PaymentMode;
  /** undefined = paid in full. */
  amountPaidPaise?: number;
  /** Purchase: GST on the whole bill (basis points). */
  gstBasisPoints?: number;
  /** Sales: old gold taken in exchange (bill's first row). */
  oldGold?: ParsedOldGold;
  lines: ParsedLine[];
  errors: string[];
};

function parseNumber(text: string): number | null {
  const cleaned = text.replace(/[₹,\s]/g, "").replace(/%$/, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/** DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, or an Excel day number. */
export function parseBillDate(text: string, today = Date.now()): number | null {
  const t = text.trim();
  if (!t) return new Date(new Date(today).toDateString()).getTime();
  if (/^\d+(\.\d+)?$/.test(t) && Number(t) > 20_000 && Number(t) < 80_000) return excelDayToDate(Number(t));
  let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(year, Number(m[2]) - 1, Number(m[1]));
    return d.getDate() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 ? d.getTime() : null;
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getDate() === Number(m[3]) ? d.getTime() : null;
  }
  return null;
}

function parseMakingMode(text: string): MakingChargeMode | null {
  const t = text.trim().toLowerCase().replace(/[^a-z%]/g, "");
  if (!t || t === "fixed" || t === "flat" || t === "rs" || t === "amount") return "fixed";
  if (t === "pergram" || t === "pergm" || t === "perg" || t === "gram" || t === "g") return "per_gram";
  if (t === "percent" || t === "%" || t === "percentage") return "percent";
  return null;
}

function parsePaymentMode(text: string): PaymentMode | null {
  const t = text.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (!t || t === "cash") return "cash";
  if (t === "upi" || t === "gpay" || t === "phonepe" || t === "paytm") return "upi";
  if (t === "card") return "card";
  if (t === "cheque" || t === "check") return "cheque";
  if (t === "bank" || t === "banktransfer" || t === "neft" || t === "rtgs" || t === "imps") return "bank_transfer";
  return null;
}

function parseMetal(text: string): Metal | undefined | null {
  const t = text.trim().toLowerCase();
  if (!t) return undefined;
  if (t.startsWith("g")) return "gold";
  if (t.startsWith("s")) return "silver";
  return null;
}

/**
 * A row's every cell, normalised the way Excel may re-save it ("5.000" → "5",
 * a typed date → a day number), so an untouched sample row of the template is
 * recognised while any changed cell makes it a real bill row.
 */
function rowSignature(kind: BillKind, get: (key: ColumnKey) => string) {
  return COLUMNS[kind]
    .map(({ key }) => {
      const text = get(key).trim();
      if (key === "date") return text ? String(parseBillDate(text, 0)) : "";
      const n = parseNumber(text);
      return n !== null && !Number.isNaN(n) ? String(n) : text.toLowerCase();
    })
    .join("|");
}
const EXAMPLE_SIGNATURES = Object.fromEntries(
  (["sale", "purchase"] as BillKind[]).map((kind) => [
    kind,
    new Set(EXAMPLE[kind].map((row) => rowSignature(kind, (key) => row[COLUMNS[kind].findIndex((c) => c.key === key)] ?? ""))),
  ]),
) as Record<BillKind, Set<string>>;

type ParseResult = { bills: ParsedBill[]; error?: string; skippedExampleRows: number };

type RowEntry = { rowNumber: number; rowLabel: string; get: (key: ColumnKey) => string };

/** One sheet's data rows, each with a cell getter by column. `sheet` names the sheet in messages. */
function sheetEntries(kind: BillKind, rows: string[][], sheet?: string): { entries: RowEntry[]; error?: string } {
  const headerIndex = rows.findIndex((r) => r.some((c) => c.trim()));
  if (headerIndex < 0) return { entries: [], error: "The sheet is empty." };
  const keys = rows[headerIndex].map((h) => headerKey(kind, h));
  for (const required of ["billNo", "party", "item", "gross"] as ColumnKey[]) {
    if (!keys.includes(required)) {
      const header = COLUMNS[kind].find((c) => c.key === required)!.header;
      return { entries: [], error: `Column "${header}" is missing. Use the ${kind === "sale" ? "Sales" : "Purchase"} template and keep its header row.` };
    }
  }
  const entries: RowEntry[] = [];
  rows.slice(headerIndex + 1).forEach((cells, offset) => {
    if (!cells.some((c) => c.trim())) return;
    const rowNumber = headerIndex + offset + 2;
    entries.push({
      rowNumber,
      rowLabel: sheet ? `${sheet} sheet, row ${rowNumber}` : `Row ${rowNumber}`,
      get: (key) => {
        const i = keys.indexOf(key);
        return i < 0 ? "" : (cells[i] ?? "").trim();
      },
    });
  });
  return { entries };
}

/**
 * Rows of cell text (header first) → bills, with every problem found listed on
 * its bill. Rows that are the template's own untouched sample bills are skipped.
 */
export function parseBillRows(kind: BillKind, rows: string[][], today = Date.now(), sheet?: string): ParseResult {
  const { entries, error } = sheetEntries(kind, rows, sheet);
  if (error) return { bills: [], error, skippedExampleRows: 0 };
  return parseEntries(kind, entries, today);
}

/** Data rows (from one sheet or several, in order) → bills. */
function parseEntries(kind: BillKind, entries: RowEntry[], today: number): ParseResult {
  const bills = new Map<string, ParsedBill>();
  let skippedExampleRows = 0;
  for (const { rowNumber, rowLabel, get } of entries) {
    if (EXAMPLE_SIGNATURES[kind].has(rowSignature(kind, get))) {
      skippedExampleRows++;
      continue;
    }
    const errors: string[] = [];
    const say = (message: string) => errors.push(`${rowLabel}: ${message}`);
    // A whole number typed in Excel may come back as "1001" or "1001.0".
    const billNo = get("billNo").replace(/\.0+$/, "");
    if (!billNo) {
      const orphan: ParsedBill = { billNo: `(${rowLabel.toLowerCase()})`, firstRow: rowNumber, billDate: 0, partyName: "", partyPhone: "", paymentMode: "cash", lines: [], errors: [`${rowLabel}: Bill No is blank.`] };
      bills.set(orphan.billNo, orphan);
      continue;
    }
    let bill = bills.get(billNo);
    if (!bill) {
      const billDate = parseBillDate(get("date"), today);
      if (billDate === null) say(`Date "${get("date")}" is not a date. Use DD-MM-YYYY.`);
      const partyName = get("party");
      if (!partyName) say(`${kind === "sale" ? "Customer" : "Supplier"} Name is blank.`);
      const gstText = get("gstBill").toLowerCase();
      const gstBill = !gstText ? undefined : ["yes", "y", "gst", "true", "1"].includes(gstText) ? true : ["no", "n", "retail", "false", "0"].includes(gstText) ? false : null;
      if (gstBill === null) say(`GST Bill must be Yes or No.`);
      const paymentMode = parsePaymentMode(get("paymentMode"));
      if (!paymentMode) say(`Payment Mode "${get("paymentMode")}" is not one of Cash, UPI, Card, Cheque, Bank.`);
      const paid = parseNumber(get("paid"));
      if (paid !== null && (Number.isNaN(paid) || paid < 0)) say(`Amount Paid must be a number of 0 or more.`);
      const billGst = parseNumber(get("gst"));
      let oldGold: ParsedOldGold | undefined;
      if (kind === "sale" && (get("oldGoldWt") || get("oldGoldRate") || get("oldGoldMelting") || get("oldGoldPurity"))) {
        const wt = parseNumber(get("oldGoldWt"));
        const rate = parseNumber(get("oldGoldRate"));
        const melting = parseNumber(get("oldGoldMelting"));
        if (wt === null || Number.isNaN(wt) || wt <= 0) say("Old Gold Wt must be more than 0 (or leave all Old Gold columns blank).");
        if (rate === null || Number.isNaN(rate) || rate <= 0) say("Old Gold Rate per g must be more than 0.");
        if (melting !== null && (Number.isNaN(melting) || melting < 0 || melting >= 100)) say("Old Gold Melting % must be from 0 to below 100.");
        if (wt && wt > 0 && rate && rate > 0 && (melting === null || (melting >= 0 && melting < 100))) {
          oldGold = { grossWeightMg: gramsToMg(wt), purity: get("oldGoldPurity").replace(/\.0+$/, ""), meltingBasisPoints: percentToBasisPoints(melting ?? 0) ?? 0, ratePerGramPaise: rupeesToPaise(rate) ?? 0 };
        }
      }
      bill = {
        billNo,
        firstRow: rowNumber,
        billDate: billDate ?? 0,
        partyName,
        partyPhone: get("phone").replace(/\.0+$/, ""),
        gstBill: gstBill ?? undefined,
        paymentMode: paymentMode ?? "cash",
        amountPaidPaise: paid === null || Number.isNaN(paid) ? undefined : rupeesToPaise(paid) ?? undefined,
        oldGold,
        gstBasisPoints: kind === "purchase" && billGst !== null && !Number.isNaN(billGst) ? percentToBasisPoints(billGst) ?? undefined : undefined,
        lines: [],
        errors: [],
      };
      bills.set(billNo, bill);
    }

    const item = get("item");
    if (!item) say("Item Name is blank.");
    const metal = parseMetal(get("metal"));
    if (metal === null) say(`Metal "${get("metal")}" must be Gold or Silver.`);
    const qty = parseNumber(get("qty"));
    if (qty !== null && (!Number.isInteger(qty) || qty < 0)) say("Qty must be a whole number.");
    const gross = parseNumber(get("gross"));
    if (gross === null || Number.isNaN(gross) || gross <= 0) say("Gross Wt must be more than 0.");
    const net = parseNumber(get("net"));
    if (net !== null && (Number.isNaN(net) || net <= 0)) say("Net Wt must be more than 0.");
    if (gross && net && net > gross) say("Net Wt cannot be more than Gross Wt.");
    const rate = parseNumber(get("rate"));
    const price = parseNumber(get("price"));
    if (rate !== null && (Number.isNaN(rate) || rate < 0)) say("Rate per g must be a number.");
    if (price !== null && (Number.isNaN(price) || price < 0)) say("Price per piece must be a number.");
    if (!(rate && rate > 0) && !(price && price > 0)) say("Enter the Rate per g (or a Price per piece).");
    const makingMode = parseMakingMode(get("makingType"));
    if (!makingMode) say(`Making Type "${get("makingType")}" must be Fixed, Per gram or Percent.`);
    const making = parseNumber(get("making"));
    if (making !== null && (Number.isNaN(making) || making < 0)) say("Making Charge must be a number.");
    if (makingMode === "percent" && making !== null && making > 100) say("Making percent cannot be more than 100.");
    const discount = parseNumber(get("discount"));
    if (discount !== null && (Number.isNaN(discount) || discount < 0)) say("Discount must be a number.");
    const lineGst = parseNumber(get("gst"));
    const wastage = parseNumber(get("wastage"));
    if (wastage !== null && (Number.isNaN(wastage) || wastage < 0 || wastage > 100)) say("Wastage % must be between 0 and 100.");
    const stoneCharge = parseNumber(get("stoneCharge"));
    if (stoneCharge !== null && (Number.isNaN(stoneCharge) || stoneCharge < 0)) say("Stone Charge must be a number.");
    if (lineGst !== null && (Number.isNaN(lineGst) || lineGst < 0 || lineGst > 100)) say("GST % must be between 0 and 100.");

    bill.errors.push(...errors);
    if (errors.length) continue;
    const grossWeightMg = gramsToMg(gross!);
    bill.lines.push({
      row: rowNumber,
      box: get("box").replace(/\.0+$/, ""),
      item,
      metal: metal ?? undefined,
      purity: get("purity").replace(/\.0+$/, ""),
      pieces: qty ?? 1,
      grossWeightMg,
      netWeightMg: net ? gramsToMg(net) : grossWeightMg,
      ratePerGramPaise: rate ? rupeesToPaise(rate) ?? 0 : 0,
      makingMode: makingMode!,
      makingValue: makingMode === "percent" ? percentToBasisPoints(making ?? 0) ?? 0 : rupeesToPaise(making ?? 0) ?? 0,
      unitPricePaise: price ? rupeesToPaise(price) ?? 0 : 0,
      discountPaise: discount ? rupeesToPaise(discount) ?? 0 : 0,
      gstBasisPoints: lineGst === null ? undefined : percentToBasisPoints(lineGst) ?? undefined,
      wastageBasisPoints: wastage ? percentToBasisPoints(wastage) ?? 0 : 0,
      stoneChargePaise: stoneCharge ? rupeesToPaise(stoneCharge) ?? 0 : 0,
    });
  }
  const list = [...bills.values()];
  if (list.length === 0) return { bills: [], error: noBillsMessage(kind, skippedExampleRows), skippedExampleRows };
  return { bills: list, skippedExampleRows };
}

function noBillsMessage(kind: BillKind, skippedExampleRows: number) {
  return (
    `No bills found. Type your bills on the "${TITLE[kind]}" sheet, one row per item, under the header row.` +
    (skippedExampleRows ? " The sample bills from the template (1001, 1002 / S-55) are only a guide and are never imported." : "")
  );
}

/**
 * A whole workbook → bills. Every sheet with the bill columns is read (the
 * bills sheet and the Example sheet, in tab order; the help sheet is not), so
 * bills typed on the Example sheet are imported too. Rows with the same Bill No
 * on two sheets are one bill.
 */
export function parseBillWorkbook(kind: BillKind, sheets: { name: string; rows: string[][] }[], today = Date.now()): ParseResult & { sheetsRead: string[] } {
  const read = sheets
    .filter((s) => s.name.trim().toLowerCase() !== HELP_SHEET.toLowerCase())
    .map((s) => ({ name: s.name, ...sheetEntries(kind, s.rows, s.name === TITLE[kind] || sheets.length === 1 ? undefined : s.name) }));
  const usable = read.filter((r) => !r.error);
  if (usable.length === 0) {
    const missingColumn = read.find((r) => r.error && r.error !== "The sheet is empty.");
    return { bills: [], error: missingColumn?.error ?? noBillsMessage(kind, 0), skippedExampleRows: 0, sheetsRead: [] };
  }
  // The sheets one after another, as if typed on one sheet: a bill may go on from one sheet to the next.
  const result = parseEntries(kind, usable.flatMap((r) => r.entries), today);
  const sheetsRead = usable.filter((r) => r.entries.some((e) => !EXAMPLE_SIGNATURES[kind].has(rowSignature(kind, e.get)))).map((r) => r.name);
  return { ...result, sheetsRead };
}

/** Reads an uploaded .xlsx or .csv file into its sheets of cell text. */
export async function readBillFile(file: File, kind: BillKind): Promise<{ name: string; rows: string[][] }[]> {
  if (/\.csv$/i.test(file.name)) return [{ name: TITLE[kind], rows: parseCsv(await file.text()) }];
  if (/\.xls$/i.test(file.name)) throw new Error("This is an old Excel (.xls) file. In Excel choose File → Save As → Excel Workbook (.xlsx), then upload that.");
  const { readXlsxSheets } = await import("./xlsx-import");
  return readXlsxSheets(new Uint8Array(await file.arrayBuffer()));
}

/** Making charge in paise for a line, the way the bill screens work it out. */
export function lineMakingPaise(line: ParsedLine) {
  const metalValue = line.unitPricePaise > 0 ? line.unitPricePaise * line.pieces : metalValuePaise(line.netWeightMg, line.ratePerGramPaise);
  return makingChargeFor(line.makingMode, line.makingValue, line.netWeightMg, metalValue);
}

/** Sale bill total (same maths as the server), given each line's GST rate. */
export function saleTotalPaise(lines: ParsedLine[], gstBp: (line: ParsedLine) => number) {
  return lines.reduce((sum, line) => {
    const result = computeSaleLine({
      unitPricePaise: line.unitPricePaise,
      pieces: line.pieces,
      grossWeightMg: line.grossWeightMg,
      stoneWeightMg: line.grossWeightMg - line.netWeightMg,
      stockNetWeightMg: line.netWeightMg,
      otherDeductionMg: 0,
      ratePerGramPaise: line.ratePerGramPaise,
      wastageBasisPoints: line.wastageBasisPoints,
      makingChargePaise: lineMakingPaise(line),
      stoneChargePaise: line.stoneChargePaise,
      lineDiscountPaise: line.discountPaise,
      gstBasisPoints: gstBp(line),
    });
    return sum + result.taxableValuePaise + result.lineTaxPaise;
  }, 0);
}

/** Purchase bill total (same maths as the purchase screen with round off on). */
export function purchaseTotalPaise(lines: ParsedLine[], gstBp: number) {
  const subtotal = lines.reduce(
    (sum, line) =>
      sum +
      computePurchaseLine({
        grossWeightMg: line.grossWeightMg,
        stoneWeightMg: line.grossWeightMg - line.netWeightMg,
        ratePerGramPaise: line.ratePerGramPaise,
        makingChargePaise: lineMakingPaise(line),
        stoneChargePaise: 0,
        lineDiscountPaise: line.discountPaise,
        unitPricePaise: line.unitPricePaise,
        pieces: line.pieces,
      }).lineTotalPaise,
    0,
  );
  const unrounded = subtotal + basisPointsOf(subtotal, gstBp);
  return Math.round(unrounded / 100) * 100;
}

/** Matches a typed purity ("22K", "22 kt", "916") to a purity label. */
export function matchPurity<T extends { label: string; metal: Metal }>(purities: T[], text: string, metal?: Metal): T | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/(kt|carat|karat|ct)$/, "k");
  const t = norm(text);
  if (!t) return undefined;
  const pool = metal ? purities.filter((p) => p.metal === metal) : purities;
  return pool.find((p) => norm(p.label) === t) ?? pool.find((p) => norm(p.label).startsWith(t) || t.startsWith(norm(p.label)));
}

/**
 * A key from the bill's contents, so uploading the same sheet again (say, after
 * fixing other rows) never books an already-imported bill twice. A bill whose
 * details were changed gets a new key and is booked as a new bill.
 */
export function importKey(kind: BillKind, bill: ParsedBill) {
  const { lines, billNo, billDate, partyName, partyPhone, gstBill, paymentMode, amountPaidPaise, gstBasisPoints } = bill;
  // Columns added later (wastage, stone charge, old gold) join the key only when filled, so a
  // sheet imported before they existed keeps its key and is still skipped when uploaded again.
  const keyLines = lines.map(({ wastageBasisPoints, stoneChargePaise, ...l }) => ({
    ...l,
    row: 0,
    ...(wastageBasisPoints ? { wastageBasisPoints } : {}),
    ...(stoneChargePaise ? { stoneChargePaise } : {}),
  }));
  const text = JSON.stringify([billNo, billDate, partyName, partyPhone, gstBill, paymentMode, amountPaidPaise, gstBasisPoints, keyLines, ...(bill.oldGold ? [bill.oldGold] : [])]);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `import:${kind}:${billNo}:${a.toString(36)}${b.toString(36)}`;
}

/** What the old gold on a sale bill is worth (weight less melting loss × rate), as the server works it out. */
export function oldGoldValuePaise(bill: ParsedBill) {
  if (!bill.oldGold) return 0;
  const { grossWeightMg, meltingBasisPoints, ratePerGramPaise } = bill.oldGold;
  return computeOldGoldExchange({ grossWeightMg, meltingDeductionBasisPoints: meltingBasisPoints, ratePerGramPaise }).exchangeValuePaise;
}

/** The `sales.create` old gold argument, given the purity it was matched to. */
export function oldGoldArgs<M>(bill: ParsedBill, metalPurityId: M | undefined) {
  if (!bill.oldGold || !metalPurityId) return undefined;
  return { metalPurityId, grossWeightMg: bill.oldGold.grossWeightMg, meltingDeductionBasisPoints: bill.oldGold.meltingBasisPoints, ratePerGramPaise: bill.oldGold.ratePerGramPaise };
}

/** One `sales.create` item, built exactly as the sale screen builds it. */
export function saleItemArgs<B, P, M, T>(line: ParsedLine, refs: { boxId?: B; productId?: P; metalPurityId?: M; metal?: Metal; taxConfigurationId?: T }) {
  return {
    ...(refs.boxId ? { boxId: refs.boxId, netWeightMg: line.netWeightMg } : { stoneWeightMg: line.grossWeightMg - line.netWeightMg }),
    productId: refs.productId,
    label: line.item,
    metal: refs.metal,
    grossWeightMg: line.grossWeightMg,
    pieces: line.pieces,
    metalPurityId: refs.metalPurityId,
    otherDeductionMg: 0,
    ratePerGramPaise: line.ratePerGramPaise,
    wastageBasisPoints: line.wastageBasisPoints,
    makingChargePaise: lineMakingPaise(line),
    makingChargeMode: line.makingMode,
    makingChargeValue: line.makingValue,
    stoneChargePaise: line.stoneChargePaise,
    taxConfigurationId: refs.taxConfigurationId,
    lineDiscountPaise: line.discountPaise || undefined,
    unitPricePaise: line.unitPricePaise || undefined,
  };
}

/** One `purchases.create` item, built exactly as the purchase screen builds it. */
export function purchaseItemArgs<B, P, M>(line: ParsedLine, refs: { productId: P; boxId?: B; metalPurityId?: M; metal?: Metal }) {
  return {
    productId: refs.productId,
    boxId: refs.boxId,
    pieces: line.pieces,
    metal: refs.metal,
    label: line.item,
    metalPurityId: refs.metalPurityId,
    grossWeightMg: line.grossWeightMg,
    stoneWeightMg: line.grossWeightMg - line.netWeightMg,
    ratePerGramPaise: line.ratePerGramPaise,
    unitPricePaise: line.unitPricePaise || undefined,
    makingChargePaise: lineMakingPaise(line),
    stoneChargePaise: 0,
    lineDiscountPaise: line.discountPaise || undefined,
  };
}

/** Payment rows for a bill: blank Amount Paid = the whole total. */
export function billPayments(bill: ParsedBill, totalPaise: number) {
  // Old gold taken in exchange counts as paid: blank Amount Paid = the rest of the bill.
  const paid = bill.amountPaidPaise ?? Math.max(0, totalPaise - oldGoldValuePaise(bill));
  return { paid, payments: paid > 0 ? [{ mode: bill.paymentMode, amountPaise: paid }] : [] };
}
