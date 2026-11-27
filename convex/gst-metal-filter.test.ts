/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** GST company with one bill holding a gold and a silver line, and one purchase of both. */
async function fixture() {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "NRK", companyType: "gst", state: "Karnataka", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    const customer = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const supplier = await ctx.db.insert("suppliers", { organizationId: org, name: "Wholesaler", state: "Karnataka", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const gold22 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9166, isActive: true });
    const silver925 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "silver", label: "925", purityBasisPoints: 9250, isActive: true });
    const gst3 = await ctx.db.insert("taxConfigurations", { organizationId: org, name: "GST 3%", cgstBasisPoints: 150, sgstBasisPoints: 150, igstBasisPoints: 300, isActive: true });
    return { userId, customer, supplier, gold22, silver925, gst3 };
  });
  const owner = t.withIdentity({ subject: `${data.userId}|s` });
  const goldBox = await owner.mutation(api.boxes.createNext, { boxNumber: 1, metal: "gold", openingWeightMg: 1_000_000 });
  const silverBox = await owner.mutation(api.boxes.createNext, { boxNumber: 2, metal: "silver", openingWeightMg: 5_000_000 });
  const line = { otherDeductionMg: 0, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, taxConfigurationId: data.gst3, pieces: 1 };
  // Gold: 10 g × ₹10,000 = ₹1,00,000. Silver: 100 g × ₹100 = ₹10,000. GST 3% each.
  await owner.mutation(api.sales.create, {
    customerId: data.customer, isGst: true, discountMode: "none", discountValue: 0, payments: [], idempotencyKey: "s1",
    items: [
      { ...line, boxId: goldBox, label: "Gold chain", metalPurityId: data.gold22, grossWeightMg: 10_000, netWeightMg: 10_000, ratePerGramPaise: 1_000_000 },
      { ...line, boxId: silverBox, label: "Silver anklet", metalPurityId: data.silver925, grossWeightMg: 100_000, netWeightMg: 100_000, ratePerGramPaise: 10_000 },
    ],
  });
  const ring = await owner.mutation(api.products.create, { name: "Ring", unit: "piece", itemType: "product" });
  const plate = await owner.mutation(api.products.create, { name: "Plate", unit: "piece", itemType: "product" });
  const buy = { stoneWeightMg: 0, makingChargePaise: 0, stoneChargePaise: 0 };
  // Purchase: gold ₹90,000 + silver ₹30,000 = ₹1,20,000 + 3% GST ₹3,600.
  await owner.mutation(api.purchases.create, {
    supplierId: data.supplier, gstBasisPoints: 300, amountPaidPaise: 0, roundOff: true, idempotencyKey: "p1",
    items: [
      { ...buy, productId: ring, boxId: goldBox, label: "Ring", metalPurityId: data.gold22, grossWeightMg: 10_000, ratePerGramPaise: 900_000 },
      { ...buy, productId: plate, boxId: silverBox, label: "Plate", metalPurityId: data.silver925, grossWeightMg: 300_000, ratePerGramPaise: 10_000 },
    ],
  });
  const range = { startDate: 0, endDate: Date.now() + 86_400_000 };
  return { owner, range };
}

describe("GST filing: Gold / Silver filter", () => {
  it("splits a mixed bill's output tax and a mixed purchase's input credit by metal", async () => {
    const { owner, range } = await fixture();
    const all = await owner.query(api.gstReports.moduleSummary, range);
    const gold = await owner.query(api.gstReports.moduleSummary, { ...range, metal: "gold" });
    const silver = await owner.query(api.gstReports.moduleSummary, { ...range, metal: "silver" });

    expect(all.output).toEqual({ taxablePaise: 11_000_000, cgstPaise: 165_000, sgstPaise: 165_000, igstPaise: 0 });
    expect(gold.output).toEqual({ taxablePaise: 10_000_000, cgstPaise: 150_000, sgstPaise: 150_000, igstPaise: 0 });
    expect(silver.output).toEqual({ taxablePaise: 1_000_000, cgstPaise: 15_000, sgstPaise: 15_000, igstPaise: 0 });
    // The bill row shows only that metal's value.
    expect(gold.sales.map((r) => r.invoiceValuePaise)).toEqual([10_300_000]);
    expect(silver.sales.map((r) => r.invoiceValuePaise)).toEqual([1_030_000]);

    expect(all.input).toEqual({ taxablePaise: 12_000_000, igstPaise: 0, cgstPaise: 180_000, sgstPaise: 180_000 });
    expect(gold.input).toEqual({ taxablePaise: 9_000_000, igstPaise: 0, cgstPaise: 135_000, sgstPaise: 135_000 });
    expect(silver.input).toEqual({ taxablePaise: 3_000_000, igstPaise: 0, cgstPaise: 45_000, sgstPaise: 45_000 });
  });

  it("GSTR-1, GSTR-3B, GSTR-9 and HSN summary follow the filter", async () => {
    const { owner, range } = await fixture();
    const g1 = await owner.query(api.gstReports.gstr1, { ...range, metal: "silver" });
    expect(g1.b2cs.map((r) => r.taxablePaise)).toEqual([1_000_000]);
    const b3 = await owner.query(api.gstReports.gstr3b, { ...range, metal: "gold" });
    expect(b3.outward.taxablePaise).toBe(10_000_000);
    expect(b3.payable).toEqual({ igstPaise: 0, cgstPaise: 15_000, sgstPaise: 15_000 });
    const g9 = await owner.query(api.gstReports.gstr9, { ...range, metal: "gold" });
    expect(g9.rows.find((r) => r.id === "4N")!.taxablePaise).toBe(10_000_000);
    const hsnGold = await owner.query(api.gstReports.hsnSummary, { ...range, metal: "gold" });
    const hsnAll = await owner.query(api.gstReports.hsnSummary, range);
    expect(hsnGold.reduce((a, r) => a + r.taxablePaise, 0)).toBe(10_000_000);
    expect(hsnAll.reduce((a, r) => a + r.taxablePaise, 0)).toBe(11_000_000);
  });
});
