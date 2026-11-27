import { describe, expect, it } from "vitest";
import type { SaleExportLine } from "./sales-export";
import { gstRateSummary, registerBills, registerTotals, salesReportSheets } from "./sales-register";

type Line = SaleExportLine & { saleId: string };
const line = (overrides: Partial<Line>): Line => ({
  saleId: "s1", invoiceNumber: "GST-0001", createdAt: new Date(2026, 10, 22).getTime(), status: "finalized", isGst: true,
  customerName: "Ravi", customerPhone: "", customerGstin: "29ABCDE1234F1Z5", stateOfSupply: "Karnataka", paymentModes: "cash, upi",
  billDiscountPaise: 1_000, oldItemDeductionPaise: 0, oldItemDeductionNote: "", oldGoldExchangePaise: 0,
  roundOffPaise: 0, billTotalPaise: 206_000, amountPaidPaise: 200_000,
  lineNumber: 1, itemName: "Ring", category: "", description: "", hsnCode: "7113", purity: "22K",
  pieces: 1, grossWeightMg: 5_000, stoneWeightMg: 0, netWeightMg: 5_000, ratePerGramPaise: 0,
  makingChargePaise: 0, lineDiscountPaise: 500, taxablePaise: 100_000, gstRateBasisPoints: 300,
  cgstPaise: 1_500, sgstPaise: 1_500, igstPaise: 0, lineTotalPaise: 103_000,
  ...overrides,
});

describe("sales register", () => {
  const lines = [
    line({}),
    line({ lineNumber: 2, itemName: "Chain" }),
    line({ saleId: "s2", invoiceNumber: "0001", isGst: false, customerGstin: "", taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, gstRateBasisPoints: 0, lineTotalPaise: 50_000, billTotalPaise: 50_000, amountPaidPaise: 50_000, billDiscountPaise: 0, lineDiscountPaise: 0, paymentModes: "cash" }),
  ];

  it("adds each bill's lines up once, with the bill-level amounts", () => {
    const [gst, retail] = registerBills(lines);
    expect(gst).toMatchObject({ invoiceNumber: "GST-0001", pieces: 2, netWeightMg: 10_000, taxablePaise: 200_000, cgstPaise: 3_000, sgstPaise: 3_000, taxPaise: 6_000, discountPaise: 2_000, totalPaise: 206_000, receivedPaise: 200_000, balancePaise: 6_000 });
    // A non-GST bill: its taxable value is the line total, no GST.
    expect(retail).toMatchObject({ taxablePaise: 50_000, taxPaise: 0, balancePaise: 0 });
    expect(registerTotals([gst, retail])).toMatchObject({ bills: 2, gstBills: 1, totalPaise: 256_000, taxPaise: 6_000, balancePaise: 6_000 });
  });

  it("totals GST per rate from GST bills only", () => {
    expect(gstRateSummary(lines)).toEqual([{ rateBasisPoints: 300, bills: 1, taxablePaise: 200_000, cgstPaise: 3_000, sgstPaise: 3_000, igstPaise: 0, taxPaise: 6_000 }]);
  });

  it("builds the four sheets, the register ending in a total row", () => {
    const sheets = salesReportSheets(lines, { from: 0, to: 1 }, "NRK");
    expect(sheets.map((s) => s.name)).toEqual(["Summary", "Sales Register", "Item-wise", "GST Rate-wise"]);
    const register = sheets[1];
    expect(register.rows).toHaveLength(3);
    expect(register.rows[2][1]).toBe("TOTAL");
    expect(register.rows[0].at(-1)).toBe("Cash, UPI");
  });
});
