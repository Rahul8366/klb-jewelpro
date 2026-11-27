/// <reference types="vite/client" />
import { expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/**
 * One gram item (purchase price ₹50/g) in a box: 20 g opening stock before the
 * period; in the period a 10 g purchase (₹500 + ₹15 GST), a 5 g sale (₹400 +
 * ₹12 GST) and a +1 g stock adjustment.
 */
async function setup() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "Shop", createdAt: 1 });
    const branchId = await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, branchId, role: "owner", status: "active", createdAt: 1 });
    const customerId = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "regular", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const supplierId = await ctx.db.insert("suppliers", { organizationId: org, name: "Wholesaler", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const productId = await ctx.db.insert("products", { organizationId: org, name: "Ring", unit: "gram", purchasePricePaise: 5000, isActive: true, createdAt: 1 });
    const boxId = await ctx.db.insert("boxes", { organizationId: org, boxNumber: 101, itemCount: 0, isActive: true, createdAt: 1 });
    const move = (direction: "in" | "out", netWeightMg: number, sourceTable: string, sourceId: string, createdAt: number) =>
      ctx.db.insert("stockMovements", { organizationId: org, productId, boxId, direction, netWeightMg, quantity: 0, sourceTable, sourceId, createdAt });

    await move("in", 20_000, "box_opening", "o1", 100);
    const purchaseId = await ctx.db.insert("purchases", { organizationId: org, branchId, supplierId, invoiceNumber: "P1", status: "finalized", subtotalPaise: 50_000, taxPaise: 1_500, totalPaise: 51_500, amountPaidPaise: 51_500, idempotencyKey: "p1", createdByUserId: userId, createdAt: 1500 });
    await ctx.db.insert("purchaseItems", { organizationId: org, purchaseId, productId, boxId, label: "Ring", grossWeightMg: 10_000, stoneWeightMg: 0, netWeightMg: 10_000, ratePerGramPaise: 5000, makingChargePaise: 0, stoneChargePaise: 0, lineTotalPaise: 50_000 });
    await move("in", 10_000, "purchases", purchaseId, 1500);
    await ctx.db.insert("payments", { organizationId: org, direction: "payment", partyType: "supplier", partyId: supplierId, sourceTable: "purchases", sourceId: purchaseId, mode: "cash", amountPaise: 51_500, createdByUserId: userId, createdAt: 1500 });

    const saleId = await ctx.db.insert("sales", { organizationId: org, branchId, customerId, documentType: "sales_invoice", invoiceNumber: "S1", status: "finalized", isGst: true, subtotalPaise: 40_000, discountPaise: 0, taxPaise: 1_200, roundOffPaise: 0, totalPaise: 41_200, amountPaidPaise: 41_200, idempotencyKey: "s1", createdByUserId: userId, createdAt: 2500 });
    await ctx.db.insert("saleItems", { organizationId: org, saleId, productId, boxId, grossWeightMg: 5_000, stoneWeightMg: 0, otherDeductionMg: 0, netWeightMg: 5_000, ratePerGramPaise: 8000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, lineTaxPaise: 1_200, lineTotalPaise: 41_200, pieces: 1 });
    await move("out", 5_000, "sales", saleId, 2500);
    await move("in", 1_000, "stock_adjustments", "a1", 2800);

    await ctx.db.insert("sales", { organizationId: org, branchId, customerId, documentType: "sales_order", invoiceNumber: "SO-1", status: "finalized", isGst: false, subtotalPaise: 10_000, discountPaise: 0, taxPaise: 0, roundOffPaise: 0, totalPaise: 10_000, amountPaidPaise: 2_000, idempotencyKey: "so1", createdByUserId: userId, createdAt: 2000 });

    for (const [kind, amountPaise, entryDate] of [["loan_taken", 100_000, 500], ["loan_repaid", 20_000, 2000], ["loan_interest", 3_000, 2000]] as const) {
      await ctx.db.insert("accountEntries", { organizationId: org, kind, name: "Bank", amountPaise, entryDate, status: "recorded", createdByUserId: userId, createdAt: entryDate });
    }
    return { userId, productId };
  });
  return { owner: t.withIdentity({ subject: `${d.userId}|session` }), ...d };
}

const range = { startDate: 1000, endDate: 3000 };

it("item profit & loss uses opening and closing stock like Vyapar", async () => {
  const { owner } = await setup();
  const [ring] = await owner.query(api.vyaparReports.itemProfitLoss, range);
  // Opening 20 g × ₹50 = ₹1,000; closing 26 g = ₹1,300.
  expect(ring).toMatchObject({
    salePaise: 41_200, purchasePaise: 51_500, openingPaise: 100_000, closingPaise: 130_000, taxPayablePaise: 1_200, taxReceivablePaise: 1_500,
  });
  // 412 − 515 − 1,000 + 1,300 + 15 − 12 = ₹200 (pre-tax: 400 − 500 + 300).
  expect(ring.netPaise).toBe(20_000);
});

it("stock detail, item detail and stock summary as of a date agree with the journal", async () => {
  const { owner, productId } = await setup();
  const [row] = await owner.query(api.vyaparReports.stockDetail, range);
  expect(row).toMatchObject({ unit: "g", openingQty: 20, purchaseQty: 10, saleQty: 5, adjustmentQty: 1, closingQty: 26, salePaise: 41_200, purchasePaise: 50_000 });

  const detail = await owner.query(api.vyaparReports.itemDetail, { ...range, productId });
  expect(detail?.openingQty).toBe(20);
  expect(detail?.closingQty).toBe(26);
  expect(detail?.rows.reduce((a, r) => a + r.purchaseQty - r.saleQty + r.adjustmentQty, 0)).toBe(6);

  expect((await owner.query(api.stockReports.itemStock, { asOf: 999 }))[0]).toMatchObject({ qty: 20, valuePaise: 100_000 });
  expect((await owner.query(api.stockReports.itemStock, {}))[0]).toMatchObject({ qty: 26, valuePaise: 130_000 });
});

it("purchase bills, orders, loan statement and cash flow ref numbers", async () => {
  const { owner } = await setup();
  expect(await owner.query(api.vyaparReports.purchaseBills, range)).toEqual([
    expect.objectContaining({ invoiceNumber: "P1", partyName: "Wholesaler", paymentType: "Cash", totalPaise: 51_500, balancePaise: 0 }),
  ]);

  const orders = await owner.query(api.vyaparReports.orders, range);
  expect(orders.list).toEqual([expect.objectContaining({ orderNumber: "SO-1", txnType: "Sale Order", advancePaise: 2_000, balancePaise: 8_000 })]);

  const loan = await owner.query(api.vyaparReports.loanStatement, range);
  expect(loan).toMatchObject({ lender: "Bank", openingPaise: 100_000, closingPaise: 80_000 });
  expect(loan.rows.map((r) => r.txnType)).toEqual(["Loan Repaid (EMI)", "Interest Paid"]);

  const cash = await owner.query(api.cashReports.cashFlow, range);
  expect(cash.rows[0]).toMatchObject({ ref: "P1", txnType: "Purchase", outPaise: 51_500 });

  const discount = await owner.query(api.vyaparReports.itemWiseDiscount, range);
  expect(discount[0]).toMatchObject({ salePaise: 41_200, discountPaise: 0, qty: 5 });
});
