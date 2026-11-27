/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** Owner of a Multipurpose company with one item in loose stock. */
async function fixture() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "Both shop", companyType: "multipurpose", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    await ctx.db.insert("currentOrganizations", { userId, organizationId: org, updatedAt: 1 });
    const customer = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const supplier = await ctx.db.insert("suppliers", { organizationId: org, name: "Wholesaler", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const product = await ctx.db.insert("products", { organizationId: org, name: "Gold chain", unit: "gram", isActive: true, createdAt: 1 });
    return { userId, customer, supplier, product };
  });
  const owner = t.withIdentity({ subject: `${d.userId}|s` });
  await owner.mutation(api.itemStock.adjust, { productId: d.product, direction: "in", weightMg: 50000, pieces: 10, reason: "Opening" });
  return { t, owner, ...d };
}

const line = { otherDeductionMg: 0, ratePerGramPaise: 600000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, grossWeightMg: 1000, stoneWeightMg: 0, pieces: 1 };
const bill = { discountMode: "none" as const, discountValue: 0, payments: [] };

describe("Multipurpose company (GST + Daily Sales)", () => {
  it("makes GST and Daily Sales bills, each in its own number series", async () => {
    const f = await fixture();
    const sale = (isGst: boolean, key: string, invoiceNumber?: string) =>
      f.owner.mutation(api.sales.create, { ...bill, customerId: f.customer, isGst, idempotencyKey: key, invoiceNumber, items: [{ ...line, productId: f.product }] });
    const numberOf = async (saleId: string) => (await f.t.run((ctx) => ctx.db.get(saleId as never)) as { invoiceNumber: string; isGst: boolean });

    const g1 = await numberOf((await sale(true, "g1")).saleId);
    const d1 = await numberOf((await sale(false, "d1")).saleId);
    const g2 = await numberOf((await sale(true, "g2")).saleId);
    const d2 = await numberOf((await sale(false, "d2")).saleId);
    expect([g1.invoiceNumber, g2.invoiceNumber, d1.invoiceNumber, d2.invoiceNumber]).toEqual(["GST-0001", "GST-0002", "0001", "0002"]);
    expect([g1.isGst, d1.isGst]).toEqual([true, false]);

    // A typed number on a GST bill joins the GST series.
    expect((await numberOf((await sale(true, "g9", "9")).saleId)).invoiceNumber).toBe("GST-0009");
    await expect(sale(true, "g9-again", "9")).rejects.toThrow("already exists");
  });

  it("keeps a saved bill's type when it is edited", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, { ...bill, customerId: f.customer, isGst: true, idempotencyKey: "g", items: [{ ...line, productId: f.product }] });
    await expect(f.owner.mutation(api.sales.update, {
      ...bill, saleId, customerId: f.customer, isGst: false, billDate: Date.now(), items: [{ ...line, productId: f.product }],
    })).rejects.toThrow("This is a GST bill");
  });

  it("allows GST or no GST on quotations and purchases", async () => {
    const f = await fixture();
    const est = { documentType: "quotation" as const, customerId: f.customer, discountMode: "none" as const, discountValue: 0,
      items: [{ productId: f.product, grossWeightMg: 1000, stoneWeightMg: 0, ratePerGramPaise: 600000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0 }] };
    await f.owner.mutation(api.sales.createEstimate, { ...est, isGst: true, idempotencyKey: "q1" });
    await f.owner.mutation(api.sales.createEstimate, { ...est, isGst: false, idempotencyKey: "q2" });
    await f.owner.mutation(api.purchases.create, {
      supplierId: f.supplier, gstBasisPoints: 300, amountPaidPaise: 0, idempotencyKey: "p1",
      items: [{ productId: f.product, label: "Chain", pieces: 1, grossWeightMg: 1000, stoneWeightMg: 0, ratePerGramPaise: 500000, makingChargePaise: 0, stoneChargePaise: 0 }],
    });
  });

  it("starts a new Multipurpose company with gold and silver purities", async () => {
    const f = await fixture();
    await f.owner.mutation(api.organizations.createCompany, { name: "Second shop", companyType: "multipurpose" });
    const purities = await f.owner.query(api.metalPurities.list, {});
    expect(new Set(purities.map((p: { metal: string }) => p.metal))).toEqual(new Set(["gold", "silver"]));
  });
});

describe("Company purposes: GST Billing and Retail Billing", () => {
  it("makes both purposes with gold and silver, GST Billing bills with GST only", async () => {
    const f = await fixture();
    for (const companyType of ["gst", "daily_sales"] as const) {
      await f.owner.mutation(api.organizations.createCompany, { name: `New ${companyType}`, companyType });
      const purities = await f.owner.query(api.metalPurities.list, {});
      expect(new Set(purities.map((p: { metal: string }) => p.metal))).toEqual(new Set(["gold", "silver"]));
    }
    const { billingMode, companyTypeLabel } = await import("./lib/companyType");
    expect(billingMode("gst")).toBe("gst");
    expect(["gst", "gst_gold", "gst_silver", "daily_sales"].map(companyTypeLabel)).toEqual(["GST Billing", "GST Billing", "GST Billing", "Retail Billing"]);
  });
});
