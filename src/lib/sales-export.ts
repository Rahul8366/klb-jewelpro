import type { XlsxCell, XlsxColumn, XlsxSheet } from "./xlsx-export";

/** One bill line as `sales.exportLines` sends it (paise and milligrams). */
export type SaleExportLine = {
  invoiceNumber: string;
  createdAt: number;
  status: string;
  isGst: boolean;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  /** Place of supply: the bill's state, else the customer's, else the shop's. */
  stateOfSupply: string;
  /** Modes the bill was paid by, e.g. "cash, upi". */
  paymentModes: string;
  /** Amount received in each mode (refunds subtracted). Absent on older callers. */
  paymentAmounts?: { mode: string; amountPaise: number }[];
  billDiscountPaise: number;
  oldItemDeductionPaise: number;
  oldItemDeductionNote: string;
  oldGoldExchangePaise: number;
  roundOffPaise: number;
  billTotalPaise: number;
  amountPaidPaise: number;
  lineNumber: number;
  itemName: string;
  category: string;
  description: string;
  hsnCode: string;
  purity: string;
  pieces: number;
  grossWeightMg: number;
  stoneWeightMg: number;
  netWeightMg: number;
  ratePerGramPaise: number;
  makingChargePaise: number;
  lineDiscountPaise: number;
  taxablePaise: number;
  gstRateBasisPoints: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
};

const rupees = (paise: number) => Math.round(paise) / 100;
const grams = (mg: number) => mg / 1000;

type Column = XlsxColumn & { value: (line: SaleExportLine, first: boolean) => XlsxCell };

/**
 * The client's columns first (Bill No … GST details), then extras.
 * Bill-level amounts sit only on the bill's first line, so Excel's column sums
 * give the right totals; the line discount is on every line.
 */
const COLUMNS: Column[] = [
  { header: "Bill No", width: 14, value: (l) => l.invoiceNumber },
  { header: "Date", format: "date", width: 12, value: (l) => l.createdAt },
  { header: "Customer Name", width: 24, value: (l) => l.customerName },
  { header: "Sl No", format: "int", width: 7, value: (l) => l.lineNumber },
  { header: "Item", width: 22, value: (l) => l.itemName },
  { header: "Category", width: 16, value: (l) => l.category },
  { header: "Description", width: 26, value: (l) => l.description },
  { header: "Purity", width: 10, value: (l) => l.purity },
  { header: "Pcs", format: "int", width: 6, value: (l) => l.pieces },
  { header: "Gross Wt (g)", format: "weight", width: 12, value: (l) => grams(l.grossWeightMg) },
  { header: "Net Wt (g)", format: "weight", width: 12, value: (l) => grams(l.netWeightMg) },
  { header: "Rate per gram (₹)", format: "money", width: 16, value: (l) => rupees(l.ratePerGramPaise) },
  { header: "Total (₹)", format: "money", width: 14, value: (l) => rupees(l.lineTotalPaise) },
  { header: "Discount (₹)", format: "money", width: 13, value: (l, first) => rupees(l.lineDiscountPaise + (first ? l.billDiscountPaise : 0)) || null },
  { header: "Old Deduction (₹)", format: "money", width: 16, value: (l, first) => (first ? rupees(l.oldItemDeductionPaise) : 0) || null },
  { header: "Old Deduction For", width: 18, value: (l, first) => (first ? l.oldItemDeductionNote : "") },
  // GST details
  { header: "Bill Type", width: 10, value: (l) => (l.isGst ? "GST" : "Non-GST") },
  { header: "HSN", width: 10, value: (l) => (l.isGst ? l.hsnCode : "") },
  { header: "GST %", format: "percent", width: 8, value: (l) => (l.isGst ? l.gstRateBasisPoints / 100 : null) },
  { header: "Taxable Value (₹)", format: "money", width: 16, value: (l) => (l.isGst ? rupees(l.taxablePaise) : null) },
  { header: "CGST (₹)", format: "money", width: 11, value: (l) => (l.isGst ? rupees(l.cgstPaise) : null) },
  { header: "SGST (₹)", format: "money", width: 11, value: (l) => (l.isGst ? rupees(l.sgstPaise) : null) },
  { header: "IGST (₹)", format: "money", width: 11, value: (l) => (l.isGst ? rupees(l.igstPaise) : null) },
  { header: "Customer GSTIN", width: 17, value: (l) => l.customerGstin },
  // Extras
  { header: "Stone Wt (g)", format: "weight", width: 12, value: (l) => grams(l.stoneWeightMg) || null },
  { header: "Making Charge (₹)", format: "money", width: 16, value: (l) => rupees(l.makingChargePaise) || null },
  { header: "Old Gold Exchange (₹)", format: "money", width: 19, value: (l, first) => (first ? rupees(l.oldGoldExchangePaise) : 0) || null },
  { header: "Round Off (₹)", format: "money", width: 12, value: (l, first) => (first ? rupees(l.roundOffPaise) : 0) || null },
  { header: "Bill Total (₹)", format: "money", width: 14, value: (l, first) => (first ? rupees(l.billTotalPaise) : null) },
  { header: "Received (₹)", format: "money", width: 13, value: (l, first) => (first ? rupees(l.amountPaidPaise) : null) },
  { header: "Phone", width: 13, value: (l) => l.customerPhone },
  { header: "Status", width: 11, value: (l) => (l.status === "cancelled" ? "Cancelled" : "Finalized") },
];

/** Lines in bill order (newest bill first, lines in order), as one Excel sheet. */
export function saleLinesSheet(name: string, lines: SaleExportLine[]): XlsxSheet {
  return {
    name,
    columns: COLUMNS.map(({ header, format, width }) => ({ header, format, width })),
    rows: lines.map((line) => COLUMNS.map((column) => column.value(line, line.lineNumber === 1))),
  };
}
