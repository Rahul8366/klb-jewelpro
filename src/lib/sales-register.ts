import { saleLinesSheet, type SaleExportLine } from "./sales-export";
import type { XlsxSheet } from "./xlsx-export";

/** One bill of the sales register, added up from its lines (paise and milligrams). */
export type RegisterBill = {
  saleId: string;
  invoiceNumber: string;
  createdAt: number;
  isGst: boolean;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  stateOfSupply: string;
  paymentModes: string;
  pieces: number;
  grossWeightMg: number;
  netWeightMg: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  discountPaise: number;
  oldItemDeductionPaise: number;
  oldGoldExchangePaise: number;
  roundOffPaise: number;
  totalPaise: number;
  receivedPaise: number;
  balancePaise: number;
};

export type GstRateRow = { rateBasisPoints: number; bills: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; taxPaise: number };

/** Bills in the order their lines come (newest first), each with its line totals added up. */
export function registerBills(lines: (SaleExportLine & { saleId: string })[]): RegisterBill[] {
  const bills = new Map<string, RegisterBill>();
  for (const line of lines) {
    let bill = bills.get(line.saleId);
    if (!bill) {
      bill = {
        saleId: line.saleId,
        invoiceNumber: line.invoiceNumber,
        createdAt: line.createdAt,
        isGst: line.isGst,
        customerName: line.customerName,
        customerPhone: line.customerPhone,
        customerGstin: line.customerGstin,
        stateOfSupply: line.stateOfSupply,
        paymentModes: line.paymentModes,
        pieces: 0,
        grossWeightMg: 0,
        netWeightMg: 0,
        taxablePaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        taxPaise: 0,
        discountPaise: line.billDiscountPaise,
        oldItemDeductionPaise: line.oldItemDeductionPaise,
        oldGoldExchangePaise: line.oldGoldExchangePaise,
        roundOffPaise: line.roundOffPaise,
        totalPaise: line.billTotalPaise,
        receivedPaise: line.amountPaidPaise,
        balancePaise: Math.max(0, line.billTotalPaise - line.amountPaidPaise),
      };
      bills.set(line.saleId, bill);
    }
    bill.pieces += line.pieces;
    bill.grossWeightMg += line.grossWeightMg;
    bill.netWeightMg += line.netWeightMg;
    bill.discountPaise += line.lineDiscountPaise;
    bill.taxablePaise += line.isGst ? line.taxablePaise : line.lineTotalPaise;
    if (line.isGst) {
      bill.cgstPaise += line.cgstPaise;
      bill.sgstPaise += line.sgstPaise;
      bill.igstPaise += line.igstPaise;
      bill.taxPaise += line.cgstPaise + line.sgstPaise + line.igstPaise;
    }
  }
  return [...bills.values()];
}

/** GST bills' lines added up per GST rate, lowest rate first. */
export function gstRateSummary(lines: (SaleExportLine & { saleId: string })[]): GstRateRow[] {
  const rows = new Map<number, GstRateRow & { saleIds: Set<string> }>();
  for (const line of lines) {
    if (!line.isGst) continue;
    const row = rows.get(line.gstRateBasisPoints) ?? { rateBasisPoints: line.gstRateBasisPoints, bills: 0, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0, saleIds: new Set<string>() };
    row.saleIds.add(line.saleId);
    row.taxablePaise += line.taxablePaise;
    row.cgstPaise += line.cgstPaise;
    row.sgstPaise += line.sgstPaise;
    row.igstPaise += line.igstPaise;
    row.taxPaise += line.cgstPaise + line.sgstPaise + line.igstPaise;
    rows.set(line.gstRateBasisPoints, row);
  }
  return [...rows.values()]
    .sort((a, b) => a.rateBasisPoints - b.rateBasisPoints)
    .map(({ saleIds, ...row }) => ({ ...row, bills: saleIds.size }));
}

export type RegisterTotals = Omit<RegisterBill, "saleId" | "invoiceNumber" | "createdAt" | "isGst" | "customerName" | "customerPhone" | "customerGstin" | "stateOfSupply" | "paymentModes"> & { bills: number; gstBills: number };

export function registerTotals(bills: RegisterBill[]): RegisterTotals {
  const totals: RegisterTotals = {
    bills: bills.length, gstBills: 0, pieces: 0, grossWeightMg: 0, netWeightMg: 0, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0,
    discountPaise: 0, oldItemDeductionPaise: 0, oldGoldExchangePaise: 0, roundOffPaise: 0, totalPaise: 0, receivedPaise: 0, balancePaise: 0,
  };
  for (const bill of bills) {
    if (bill.isGst) totals.gstBills += 1;
    for (const key of Object.keys(totals) as (keyof RegisterTotals)[]) {
      if (key === "bills" || key === "gstBills") continue;
      totals[key] += bill[key];
    }
  }
  return totals;
}

const rupees = (paise: number) => Math.round(paise) / 100;
const grams = (mg: number) => mg / 1000;
const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", cheque: "Cheque", bank_transfer: "Bank Transfer", old_gold_exchange: "Old Gold Exchange" };
export const paymentModeLabel = (modes: string) => modes.split(", ").filter(Boolean).map((m) => MODE_LABEL[m] ?? m).join(", ");

/**
 * The full sales report workbook for the accountant: a summary, the bill-wise
 * sales register, every bill line, and GST rate-wise totals. Only live bills:
 * deleted bills are never in it.
 */
export function salesReportSheets(lines: (SaleExportLine & { saleId: string })[], period: { from: number; to: number }, shopName?: string): XlsxSheet[] {
  const bills = registerBills(lines);
  const totals = registerTotals(bills);
  const rates = gstRateSummary(lines);
  const day = (ms: number) => new Date(ms).toLocaleDateString("en-IN");

  const summary: XlsxSheet = {
    name: "Summary",
    columns: [{ header: "Particulars", width: 30 }, { header: "Value", width: 22 }],
    rows: [
      ["Shop", shopName ?? ""],
      ["Period", `${day(period.from)} to ${day(period.to)}`],
      ["Number of bills", totals.bills],
      ["GST bills", totals.gstBills],
      ["Non-GST bills", totals.bills - totals.gstBills],
      ["Pieces", totals.pieces],
      ["Gross weight (g)", grams(totals.grossWeightMg)],
      ["Net weight (g)", grams(totals.netWeightMg)],
      ["Taxable value (₹)", rupees(totals.taxablePaise)],
      ["CGST (₹)", rupees(totals.cgstPaise)],
      ["SGST (₹)", rupees(totals.sgstPaise)],
      ["IGST (₹)", rupees(totals.igstPaise)],
      ["Total GST (₹)", rupees(totals.taxPaise)],
      ["Discount (₹)", rupees(totals.discountPaise)],
      ["Old item deduction (₹)", rupees(totals.oldItemDeductionPaise)],
      ["Old gold exchange (₹)", rupees(totals.oldGoldExchangePaise)],
      ["Round off (₹)", rupees(totals.roundOffPaise)],
      ["Total sales (₹)", rupees(totals.totalPaise)],
      ["Received (₹)", rupees(totals.receivedPaise)],
      ["Balance due (₹)", rupees(totals.balancePaise)],
    ],
  };

  const register: XlsxSheet = {
    name: "Sales Register",
    columns: [
      { header: "Date", format: "date", width: 12 },
      { header: "Bill No", width: 12 },
      { header: "Party Name", width: 24 },
      { header: "Phone", width: 13 },
      { header: "GSTIN", width: 17 },
      { header: "Place of Supply", width: 16 },
      { header: "Bill Type", width: 10 },
      { header: "Pcs", format: "int", width: 6 },
      { header: "Gross Wt (g)", format: "weight", width: 12 },
      { header: "Net Wt (g)", format: "weight", width: 12 },
      { header: "Taxable Value (₹)", format: "money", width: 16 },
      { header: "CGST (₹)", format: "money", width: 11 },
      { header: "SGST (₹)", format: "money", width: 11 },
      { header: "IGST (₹)", format: "money", width: 11 },
      { header: "Total GST (₹)", format: "money", width: 13 },
      { header: "Discount (₹)", format: "money", width: 12 },
      { header: "Old Deduction (₹)", format: "money", width: 15 },
      { header: "Old Gold Exchange (₹)", format: "money", width: 18 },
      { header: "Round Off (₹)", format: "money", width: 12 },
      { header: "Bill Total (₹)", format: "money", width: 14 },
      { header: "Received (₹)", format: "money", width: 13 },
      { header: "Balance (₹)", format: "money", width: 12 },
      { header: "Payment Mode", width: 18 },
    ],
    rows: [
      ...bills.map((b) => [
        b.createdAt, b.invoiceNumber, b.customerName, b.customerPhone, b.customerGstin, b.stateOfSupply, b.isGst ? "GST" : "Non-GST",
        b.pieces, grams(b.grossWeightMg), grams(b.netWeightMg), rupees(b.taxablePaise),
        b.isGst ? rupees(b.cgstPaise) : null, b.isGst ? rupees(b.sgstPaise) : null, b.isGst ? rupees(b.igstPaise) : null, b.isGst ? rupees(b.taxPaise) : null,
        rupees(b.discountPaise) || null, rupees(b.oldItemDeductionPaise) || null, rupees(b.oldGoldExchangePaise) || null, rupees(b.roundOffPaise) || null,
        rupees(b.totalPaise), rupees(b.receivedPaise), rupees(b.balancePaise), paymentModeLabel(b.paymentModes),
      ]),
      [
        null, "TOTAL", `${totals.bills} bills`, "", "", "", "",
        totals.pieces, grams(totals.grossWeightMg), grams(totals.netWeightMg), rupees(totals.taxablePaise),
        rupees(totals.cgstPaise), rupees(totals.sgstPaise), rupees(totals.igstPaise), rupees(totals.taxPaise),
        rupees(totals.discountPaise), rupees(totals.oldItemDeductionPaise), rupees(totals.oldGoldExchangePaise), rupees(totals.roundOffPaise),
        rupees(totals.totalPaise), rupees(totals.receivedPaise), rupees(totals.balancePaise), "",
      ],
    ],
  };

  const rateSheet: XlsxSheet = {
    name: "GST Rate-wise",
    columns: [
      { header: "GST %", format: "percent", width: 8 },
      { header: "Bills", format: "int", width: 7 },
      { header: "Taxable Value (₹)", format: "money", width: 16 },
      { header: "CGST (₹)", format: "money", width: 12 },
      { header: "SGST (₹)", format: "money", width: 12 },
      { header: "IGST (₹)", format: "money", width: 12 },
      { header: "Total GST (₹)", format: "money", width: 13 },
    ],
    rows: rates.map((r) => [r.rateBasisPoints / 100, r.bills, rupees(r.taxablePaise), rupees(r.cgstPaise), rupees(r.sgstPaise), rupees(r.igstPaise), rupees(r.taxPaise)]),
  };

  return [summary, register, saleLinesSheet("Item-wise", lines), rateSheet];
}
