import { registerBills, paymentModeLabel } from "./sales-register";
import type { SaleExportLine } from "./sales-export";
import type { XlsxColumn, XlsxCell, XlsxSheet } from "./xlsx-export";

/**
 * The Sale report Excel in Vyapar's layout: a "Generated on …" line, then one
 * row per bill on "Sale Report" and (optionally) one row per line on "Item
 * Details". Which columns appear is chosen in the Select Report Options dialog.
 */

export type SaleExcelOption =
  | "date" | "invoiceNo" | "partyName" | "total" | "paymentType" | "received" | "balance"
  | "itemDetails" | "paymentStatus" | "phone" | "paymentBreakup" | "gstin";

export const SALE_EXCEL_OPTIONS: { key: SaleExcelOption; label: string; defaultOn: boolean }[] = [
  { key: "date", label: "Date", defaultOn: true },
  { key: "itemDetails", label: "Item Details", defaultOn: true },
  { key: "invoiceNo", label: "Invoice No.", defaultOn: true },
  { key: "paymentStatus", label: "Payment Status", defaultOn: true },
  { key: "partyName", label: "Party Name", defaultOn: true },
  { key: "phone", label: "Party's Phone No.", defaultOn: false },
  { key: "total", label: "Total", defaultOn: true },
  { key: "paymentBreakup", label: "Show Payment Breakup", defaultOn: false },
  { key: "paymentType", label: "Payment Type", defaultOn: true },
  { key: "gstin", label: "Party's GSTIN", defaultOn: true },
  { key: "received", label: "Received/Paid", defaultOn: true },
  { key: "balance", label: "Balance Due", defaultOn: true },
];

const MODE_ORDER = ["cash", "upi", "card", "cheque", "bank_transfer", "old_gold_exchange"];
const rupees = (paise: number) => Math.round(paise) / 100;

function generatedOn(now: Date) {
  const date = now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `Generated on ${date} at ${time}`;
}

export function paymentStatus(totalPaise: number, receivedPaise: number) {
  if (receivedPaise >= totalPaise) return "Paid";
  return receivedPaise > 0 ? "Partial" : "Unpaid";
}

export function vyaparSaleSheets(lines: (SaleExportLine & { saleId: string })[], options: Set<SaleExcelOption>, now = new Date()): XlsxSheet[] {
  const on = (k: SaleExcelOption) => options.has(k);
  const bills = registerBills(lines);
  const amountsBySale = new Map<string, Map<string, number>>();
  for (const line of lines) {
    if (amountsBySale.has(line.saleId)) continue;
    amountsBySale.set(line.saleId, new Map((line.paymentAmounts ?? []).map((p) => [p.mode, p.amountPaise])));
  }
  const breakupModes = on("paymentBreakup")
    ? MODE_ORDER.filter((m) => [...amountsBySale.values()].some((a) => a.get(m)))
    : [];

  type Col = XlsxColumn & { value: (b: (typeof bills)[number]) => XlsxCell };
  const cols: Col[] = [];
  if (on("date")) cols.push({ header: "Date", format: "date", width: 12, value: (b) => b.createdAt });
  if (on("invoiceNo")) cols.push({ header: "Invoice No", width: 12, value: (b) => b.invoiceNumber });
  if (on("partyName")) cols.push({ header: "Party Name", width: 28, value: (b) => b.customerName });
  if (on("phone")) cols.push({ header: "Party Phone No.", width: 14, value: (b) => b.customerPhone });
  if (on("gstin")) cols.push({ header: "GSTIN", width: 17, value: (b) => b.customerGstin });
  cols.push({ header: "Transaction Type", width: 16, value: () => "Sale" });
  if (on("total")) cols.push({ header: "Total Amount", format: "money", width: 14, value: (b) => rupees(b.totalPaise) });
  if (on("paymentType")) cols.push({ header: "Payment Type", width: 16, value: (b) => paymentModeLabel(b.paymentModes) });
  for (const mode of breakupModes) {
    cols.push({ header: paymentModeLabel(mode), format: "money", width: 13, value: (b) => rupees(amountsBySale.get(b.saleId)?.get(mode) ?? 0) || null });
  }
  if (on("received")) cols.push({ header: "Received/Paid Amount", format: "money", width: 18, value: (b) => rupees(b.receivedPaise) });
  if (on("balance")) cols.push({ header: "Balance Due", format: "money", width: 13, value: (b) => rupees(b.balancePaise) });
  if (on("paymentStatus")) cols.push({ header: "Payment Status", width: 14, value: (b) => paymentStatus(b.totalPaise, b.receivedPaise) });

  const preamble = [generatedOn(now)];
  const sheets: XlsxSheet[] = [
    { name: "Sale Report", preamble, columns: cols, rows: bills.map((b) => cols.map((c) => c.value(b))) },
  ];

  if (on("itemDetails")) {
    sheets.push({
      name: "Item Details",
      preamble,
      columns: [
        { header: "Date", format: "date", width: 12 },
        { header: "Invoice No", width: 12 },
        { header: "Party Name", width: 28 },
        { header: "Item Name", width: 24 },
        { header: "HSN/SAC", width: 10 },
        { header: "Purity", width: 10 },
        { header: "Quantity", format: "int", width: 9 },
        { header: "Gross Wt (g)", format: "weight", width: 12 },
        { header: "Net Wt (g)", format: "weight", width: 12 },
        { header: "Rate/g", format: "money", width: 12 },
        { header: "Making Charge", format: "money", width: 13 },
        { header: "Discount", format: "money", width: 11 },
        { header: "Tax %", format: "percent", width: 8 },
        { header: "Tax", format: "money", width: 11 },
        { header: "Amount", format: "money", width: 13 },
      ],
      rows: lines.map((l) => [
        l.createdAt, l.invoiceNumber, l.customerName, l.itemName, l.hsnCode, l.purity, l.pieces,
        l.grossWeightMg / 1000, l.netWeightMg / 1000, rupees(l.ratePerGramPaise) || null, rupees(l.makingChargePaise) || null,
        rupees(l.lineDiscountPaise) || null, l.isGst ? l.gstRateBasisPoints / 100 : null,
        l.isGst ? rupees(l.cgstPaise + l.sgstPaise + l.igstPaise) : null, rupees(l.lineTotalPaise),
      ]),
    });
  }
  return sheets;
}
