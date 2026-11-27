/// <reference types="vite/client" />
/**
 * End-to-end billing checks, worked out by hand: every rupee and gram below
 * was calculated on paper, not copied from the code. Each test follows a
 * bill from the box, through the invoice and GST, to the customer's balance
 * and the dashboard — then edits and cancels it and checks everything again.
 */
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function fixture(companyType: "daily_sales" | "gst_gold") {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "NRK", companyType, state: "Karnataka", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    const local = await ctx.db.insert("customers", { organizationId: org, name: "Asha", state: "Karnataka", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const outOfState = await ctx.db.insert("customers", { organizationId: org, name: "Ravi", state: "Maharashtra", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const chain = await ctx.db.insert("products", { organizationId: org, name: "Gold chain", unit: "gram", isActive: true, createdAt: 1 });
    const ring = await ctx.db.insert("products", { organizationId: org, name: "Gold ring", unit: "piece", isActive: true, createdAt: 1 });
    const gold22 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9160, isActive: true });
    const gst3 = await ctx.db.insert("taxConfigurations", { organizationId: org, name: "GST 3%", cgstBasisPoints: 150, sgstBasisPoints: 150, igstBasisPoints: 300, isActive: true });
    return { userId, org, local, outOfState, chain, ring, gold22, gst3 };
  });
  const owner = t.withIdentity({ subject: `${data.userId}|s` });
  const box = await owner.mutation(api.boxes.createNext, { boxNumber: 1, metal: "gold", label: "Gold" });
  const boxState = async () => {
    const b = (await owner.query(api.boxes.list, {})).find((x) => x._id === box)!;
    return { weightMg: b.weightMg, pieces: b.pieces, entries: Object.fromEntries(b.entries.map((e) => [e.productName, { weightMg: e.weightMg, netWeightMg: e.netWeightMg, pieces: e.pieces }])) };
  };
  const balance = async (customerId: Id<"customers">) => (await t.run((ctx) => ctx.db.get(customerId)))!.currentBalancePaise ?? 0;
  const soldToday = async () => (await owner.query(api.dashboard.getSoldPeriods, {})).today;
  const summary = () => owner.query(api.dashboard.getSummary, {});
  return { t, owner, box, boxState, balance, soldToday, summary, ...data };
}
type F = Awaited<ReturnType<typeof fixture>>;

const line = (f: F, over: Record<string, unknown>) => ({
  boxId: f.box, metal: "gold" as const, metalPurityId: f.gold22, otherDeductionMg: 0,
  wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, ...over,
});
const bill = (customerId: Id<"customers">, isGst: boolean, items: unknown[], extra: Record<string, unknown> = {}) => ({
  customerId, isGst, items: items as never, discountMode: "none" as const, discountValue: 0, payments: [], ...extra,
});

describe("Daily Sales: client example — 10 g chain in the box, customer takes 8 g", () => {
  it("box, bill amount, customer balance and dashboard stay right through sale, edit and cancel", async () => {
    const f = await fixture("daily_sales");
    await f.owner.mutation(api.boxEntries.add, { boxId: f.box, productId: f.chain, metalPurityId: f.gold22, grossWeightMg: 10_000, netWeightMg: 10_000, pieces: 1 });
    expect(await f.boxState()).toMatchObject({ weightMg: 10_000, pieces: 1 });

    // Sale: gross 10 g picked, net 8 g given. Rate ₹6,000/g, making ₹500/g, ₹20,000 paid in cash.
    // Metal 8 × 6,000 = ₹48,000; making 8 × 500 = ₹4,000; total ₹52,000; balance ₹32,000.
    const chainLine = (netMg: number) => line(f, { productId: f.chain, grossWeightMg: 10_000, netWeightMg: netMg, pieces: 0, ratePerGramPaise: 600_000, makingChargeMode: "per_gram", makingChargeValue: 50_000 });
    const payments = [{ mode: "cash" as const, amountPaise: 2_000_000 }];
    const { saleId } = await f.owner.mutation(api.sales.create, { ...bill(f.local, false, [chainLine(8_000)], { payments }), idempotencyKey: "a1" });

    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.items[0]).toMatchObject({ grossWeightMg: 10_000, stoneWeightMg: 2_000, netWeightMg: 8_000, makingChargePaise: 400_000, lineTaxPaise: 0, lineTotalPaise: 5_200_000 });
    expect(invoice.sale).toMatchObject({ subtotalPaise: 5_200_000, taxPaise: 0, totalPaise: 5_200_000, amountPaidPaise: 2_000_000 });
    // The whole 10 g gross leaves the box; the bill is priced on the 8 g net.
    expect(await f.boxState()).toMatchObject({ weightMg: 0, entries: { "Gold chain": { weightMg: 0, netWeightMg: 0 } } });
    expect(await f.balance(f.local)).toBe(3_200_000);
    expect(await f.soldToday()).toMatchObject({ bills: 1, amountPaise: 5_200_000, goldNetMg: 8_000 });
    expect(await f.summary()).toMatchObject({ todaysSalesPaise: 5_200_000, goldStockMg: 0, totalReceivablesPaise: 3_200_000, todaysPaymentsByMode: { cash: 2_000_000 } });

    // Edit to 9 g net: metal ₹54,000 + making ₹4,500 = ₹58,500; balance ₹38,500; the box stays empty (10 g gross left).
    for (let i = 0; i < 2; i++) await f.owner.mutation(api.sales.update, { ...bill(f.local, false, [chainLine(9_000)], { payments }), saleId, billDate: Date.now() });
    expect((await f.owner.query(api.sales.getInvoiceData, { saleId })).sale).toMatchObject({ totalPaise: 5_850_000, amountPaidPaise: 2_000_000 });
    expect(await f.boxState()).toMatchObject({ weightMg: 0 });
    expect(await f.balance(f.local)).toBe(3_850_000);
    expect(await f.soldToday()).toMatchObject({ bills: 1, amountPaise: 5_850_000, goldNetMg: 9_000 });
    expect(await f.summary()).toMatchObject({ todaysSalesPaise: 5_850_000, goldStockMg: 0, totalReceivablesPaise: 3_850_000, todaysPaymentsByMode: { cash: 2_000_000 } });

    // Cancel: everything back to the start.
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "test" });
    expect(await f.boxState()).toMatchObject({ weightMg: 10_000, pieces: 1, entries: { "Gold chain": { weightMg: 10_000, netWeightMg: 10_000, pieces: 1 } } });
    expect(await f.balance(f.local)).toBe(0);
    expect(await f.soldToday()).toMatchObject({ bills: 0, amountPaise: 0, goldNetMg: 0 });
    expect(await f.summary()).toMatchObject({ todaysSalesPaise: 0, goldStockMg: 10_000, totalReceivablesPaise: 0 });
  });

  it("old item worth more than the new item: the shop returns the difference in cash", async () => {
    const f = await fixture("daily_sales");
    await f.owner.mutation(api.boxEntries.add, { boxId: f.box, productId: f.chain, metalPurityId: f.gold22, grossWeightMg: 10_000, netWeightMg: 10_000, pieces: 1 });
    // New item ₹50,000 (5 g × ₹10,000); old item ₹55,000 → return ₹5,000 to the customer.
    const items = [line(f, { productId: f.chain, grossWeightMg: 5_000, netWeightMg: 5_000, pieces: 0, ratePerGramPaise: 1_000_000 })];
    const args = (payments: { mode: "cash"; amountPaise: number }[], key: string) =>
      ({ ...bill(f.local, false, items, { oldItemDeductionPaise: 5_500_000, payments }), idempotencyKey: key });
    await expect(f.owner.mutation(api.sales.create, args([{ mode: "cash", amountPaise: 600_000 }], "r0"))).rejects.toThrow("cannot be more than");
    const { saleId } = await f.owner.mutation(api.sales.create, args([{ mode: "cash", amountPaise: 500_000 }], "r1"));
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.sale).toMatchObject({ totalPaise: -500_000, amountPaidPaise: -500_000 });
    expect(invoice.payments).toMatchObject([{ direction: "payment", mode: "cash", amountPaise: 500_000 }]);
    expect(await f.balance(f.local)).toBe(0);
    const ledger = await f.t.run((ctx) => ctx.db.query("customerLedgerEntries").collect());
    expect(ledger.at(-1)).toMatchObject({ debitPaise: 500_000, creditPaise: 500_000 });

    // Nothing handed over yet: the ₹5,000 stays on the customer's account as money the shop owes.
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "redo" });
    const { saleId: unpaid } = await f.owner.mutation(api.sales.create, args([], "r2"));
    expect(await f.balance(f.local)).toBe(-500_000);
    await f.owner.mutation(api.sales.cancel, { saleId: unpaid, reason: "undo" });
    expect(await f.balance(f.local)).toBe(0);
  });

  it("two lines, % bill discount, old-item deduction and pieces from the same box", async () => {
    const f = await fixture("daily_sales");
    await f.owner.mutation(api.boxEntries.add, { boxId: f.box, productId: f.ring, metalPurityId: f.gold22, grossWeightMg: 30_000, netWeightMg: 28_500, pieces: 3 });
    await f.owner.mutation(api.boxEntries.add, { boxId: f.box, productId: f.chain, metalPurityId: f.gold22, grossWeightMg: 50_000, netWeightMg: 50_000, pieces: 0 });
    // Ring: 1 pc, gross 10 g, net 9.5 g × ₹6,000 = ₹57,000, making fixed ₹2,000, wastage 5% = ₹2,850 → ₹61,850.
    // Chain: 12.345 g × ₹6,000 = ₹74,070, making 10% = ₹7,407 → ₹81,477.
    // Subtotal ₹1,43,327; 2% discount = ₹2,866.54 → ₹1,40,460.46; old item −₹10,000 → ₹1,30,460.46.
    const items = [
      line(f, { productId: f.ring, grossWeightMg: 10_000, netWeightMg: 9_500, pieces: 1, ratePerGramPaise: 600_000, wastageBasisPoints: 500, makingChargeMode: "fixed", makingChargeValue: 200_000 }),
      line(f, { productId: f.chain, grossWeightMg: 12_345, netWeightMg: 12_345, pieces: 0, ratePerGramPaise: 600_000, makingChargeMode: "percent", makingChargeValue: 1000 }),
    ];
    const { saleId } = await f.owner.mutation(api.sales.create, { ...bill(f.local, false, items, { discountMode: "percent", discountValue: 200, oldItemDeductionPaise: 1_000_000 }), idempotencyKey: "b1" });
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.items.map((i) => i.lineTotalPaise)).toEqual([6_185_000, 8_147_700]);
    expect(invoice.sale).toMatchObject({ subtotalPaise: 14_332_700, discountPaise: 286_654, oldItemDeductionPaise: 1_000_000, totalPaise: 13_046_046 });
    // Box gives up gross weight: 80 g − (10 + 12.345) g = 57.655 g; ring pieces 3 → 2.
    expect(await f.boxState()).toMatchObject({ weightMg: 57_655, pieces: 2, entries: { "Gold ring": { weightMg: 20_000, pieces: 2 }, "Gold chain": { weightMg: 37_655 } } });
    expect(await f.soldToday()).toMatchObject({ bills: 1, amountPaise: 13_046_046, goldNetMg: 21_845 });
    expect(await f.balance(f.local)).toBe(13_046_046);
  });

  it("refuses to sell more than the box holds, and changes nothing", async () => {
    const f = await fixture("daily_sales");
    await f.owner.mutation(api.boxEntries.add, { boxId: f.box, productId: f.chain, metalPurityId: f.gold22, grossWeightMg: 10_000, netWeightMg: 10_000, pieces: 1 });
    const tooMuch = line(f, { productId: f.chain, grossWeightMg: 12_000, netWeightMg: 11_000, pieces: 0, ratePerGramPaise: 600_000 });
    await expect(f.owner.mutation(api.sales.create, { ...bill(f.local, false, [tooMuch]), idempotencyKey: "c1" })).rejects.toThrow(/Not enough/);
    expect(await f.boxState()).toMatchObject({ weightMg: 10_000, pieces: 1 });
    expect(await f.soldToday()).toMatchObject({ bills: 0, amountPaise: 0 });
  });
});

describe("GST company: GST, wastage, making %, stone charge, line discount, old gold", () => {
  it("prices the line, splits CGST/SGST, and updates box, balance and dashboard", async () => {
    const f = await fixture("gst_gold");
    await f.owner.mutation(api.boxEntries.add, { boxId: f.box, productId: f.ring, metalPurityId: f.gold22, grossWeightMg: 20_000, netWeightMg: 18_000, pieces: 2 });
    // 1 ring: gross 10 g, net 9 g × ₹7,000 = ₹63,000; wastage 8% = ₹5,040; making 10% = ₹6,300;
    // stone ₹500; line discount ₹1,000 → taxable ₹73,840; GST 3% = ₹2,215.20 → ₹76,055.20.
    const ringLine = line(f, { productId: f.ring, grossWeightMg: 10_000, netWeightMg: 9_000, pieces: 1, ratePerGramPaise: 700_000, wastageBasisPoints: 800, makingChargeMode: "percent", makingChargeValue: 1000, stoneChargePaise: 50_000, lineDiscountPaise: 100_000, taxConfigurationId: f.gst3 });
    // Paid: old gold 2 g − 10% melting = 1.8 g × ₹6,500 = ₹11,700, plus ₹50,000 UPI → ₹61,700; balance ₹14,355.20.
    const { saleId } = await f.owner.mutation(api.sales.create, {
      ...bill(f.local, true, [ringLine], { payments: [{ mode: "upi", amountPaise: 5_000_000 }] }),
      oldGoldExchange: { metalPurityId: f.gold22, grossWeightMg: 2_000, meltingDeductionBasisPoints: 1000, ratePerGramPaise: 650_000 },
      idempotencyKey: "g1",
    });
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.items[0]).toMatchObject({ netWeightMg: 9_000, lineTaxPaise: 221_520, lineTotalPaise: 7_605_520 });
    expect(invoice.sale).toMatchObject({ isGst: true, subtotalPaise: 7_384_000, taxPaise: 221_520, totalPaise: 7_605_520, amountPaidPaise: 6_170_000 });
    expect(invoice.gst).toMatchObject({ cgstPaise: 110_760, sgstPaise: 110_760, igstPaise: 0 });
    expect(await f.boxState()).toMatchObject({ weightMg: 10_000, pieces: 1 });
    expect(await f.balance(f.local)).toBe(1_435_520);
    expect(await f.soldToday()).toMatchObject({ bills: 1, amountPaise: 7_605_520, goldNetMg: 9_000 });
    expect(await f.summary()).toMatchObject({ todaysSalesPaise: 7_605_520, todaysOldGoldExchangePaise: 1_170_000, todaysPaymentsByMode: { upi: 5_000_000 }, goldStockMg: 10_000 });

    // Customer from another state: the same 3% is charged as IGST.
    const { saleId: igstSale } = await f.owner.mutation(api.sales.create, { ...bill(f.outOfState, true, [ringLine]), idempotencyKey: "g2" });
    expect((await f.owner.query(api.sales.getInvoiceData, { saleId: igstSale })).gst).toMatchObject({ cgstPaise: 0, sgstPaise: 0, igstPaise: 221_520 });
    expect(await f.boxState()).toMatchObject({ weightMg: 0, pieces: 0 });
    expect(await f.soldToday()).toMatchObject({ bills: 2, amountPaise: 15_211_040, goldNetMg: 18_000 });
  });
});
