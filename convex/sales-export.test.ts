/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** Owner of a Multipurpose company with a 22K ring (category Rings, HSN 7113) in item stock. */
async function fixture() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const staffId = await ctx.db.insert("users", { name: "Staff" });
    const org = await ctx.db.insert("organizations", { name: "Shop", companyType: "multipurpose", state: "Karnataka", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    await ctx.db.insert("memberships", { userId: staffId, organizationId: org, role: "staff", status: "active", createdAt: 1,
      access: [{ area: "sale", view: false, add: false, edit: false, delete: false }] });
    for (const id of [userId, staffId]) await ctx.db.insert("currentOrganizations", { userId: id, organizationId: org, updatedAt: 1 });
    const customer = await ctx.db.insert("customers", { organizationId: org, name: "Asha", gstin: "29ABCDE1234F1Z5", state: "Karnataka", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const category = await ctx.db.insert("stockCategories", { organizationId: org, name: "Rings" });
    const purity = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9166, isActive: true });
    const tax = await ctx.db.insert("taxConfigurations", { organizationId: org, name: "GST 3%", cgstBasisPoints: 150, sgstBasisPoints: 150, igstBasisPoints: 300, isActive: true });
    const product = await ctx.db.insert("products", { organizationId: org, name: "Ring", description: "Ladies ring", hsnCode: "7113", stockCategoryId: category, unit: "gram", isActive: true, createdAt: 1 });
    return { userId, staffId, customer, purity, tax, product };
  });
  const owner = t.withIdentity({ subject: `${d.userId}|s` });
  const staff = t.withIdentity({ subject: `${d.staffId}|s` });
  await owner.mutation(api.itemStock.adjust, { productId: d.product, direction: "in", weightMg: 50000, pieces: 10, reason: "Opening" });
  return { t, owner, staff, ...d };
}

describe("Sales Excel export (item-wise)", () => {
  it("gives one row per bill line with item, purity, weights, discount, old deduction and GST split", async () => {
    const f = await fixture();
    const item = { productId: f.product, metalPurityId: f.purity, taxConfigurationId: f.tax, grossWeightMg: 5250, stoneWeightMg: 250, otherDeductionMg: 0,
      ratePerGramPaise: 600000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, pieces: 1 };
    await f.owner.mutation(api.sales.create, {
      customerId: f.customer, isGst: true, idempotencyKey: "g1", discountMode: "none", discountValue: 0, payments: [],
      oldItemDeductionPaise: 100000, oldItemDeductionNote: "old ring",
      items: [item, { ...item, label: "Gents ring", lineDiscountPaise: 50000 }],
    });
    await f.owner.mutation(api.sales.create, {
      customerId: f.customer, isGst: false, idempotencyKey: "d1", discountMode: "none", discountValue: 0, payments: [], items: [{ ...item, taxConfigurationId: undefined }],
    });

    const rows = await f.owner.query(api.sales.exportLines, {});
    expect(rows).toHaveLength(3);
    const gst = rows.filter((row) => row.isGst);
    expect(gst.map((row) => [row.invoiceNumber, row.lineNumber, row.description])).toEqual([["GST-0001", 1, "Ladies ring"], ["GST-0001", 2, "Gents ring"]]);
    const [first] = gst;
    expect(first).toMatchObject({
      customerName: "Asha", customerGstin: "29ABCDE1234F1Z5", itemName: "Ring", category: "Rings", purity: "22K", hsnCode: "7113",
      pieces: 1, grossWeightMg: 5250, netWeightMg: 5000, ratePerGramPaise: 600000, oldItemDeductionPaise: 100000, oldItemDeductionNote: "old ring",
      gstRateBasisPoints: 300, igstPaise: 0,
    });
    expect(first.taxablePaise).toBe(3_000_000);
    expect(first.cgstPaise + first.sgstPaise).toBe(90_000);
    expect(first.cgstPaise).toBe(45_000);
    expect(gst[1].lineDiscountPaise).toBe(50000);
    expect(rows.find((row) => !row.isGst)).toMatchObject({ invoiceNumber: "0001", cgstPaise: 0, sgstPaise: 0, igstPaise: 0 });
    // The cost snapshot never leaves the server.
    expect(rows.some((row) => "purchasePricePaise" in row)).toBe(false);
  });

  it("keeps to the date range and needs Sale view rights", async () => {
    const f = await fixture();
    await f.owner.mutation(api.sales.create, {
      customerId: f.customer, isGst: false, idempotencyKey: "d1", discountMode: "none", discountValue: 0, payments: [],
      items: [{ productId: f.product, grossWeightMg: 1000, stoneWeightMg: 0, otherDeductionMg: 0, ratePerGramPaise: 600000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, pieces: 1 }],
    });
    expect(await f.owner.query(api.sales.exportLines, { from: Date.now() + 86_400_000 })).toHaveLength(0);
    expect(await f.owner.query(api.sales.exportLines, { to: Date.now() + 1000 })).toHaveLength(1);
    await expect(f.staff.query(api.sales.exportLines, {})).rejects.toThrow("cannot view");
  });
});
