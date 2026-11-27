/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** Retail shop with a 22K gold box holding 20 g of chain. */
async function fixture() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "NRK", companyType: "daily_sales", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    const customer = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const supplier = await ctx.db.insert("suppliers", { organizationId: org, name: "Wholesaler", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const chain = await ctx.db.insert("products", { organizationId: org, name: "Chain", unit: "gram", isActive: true, createdAt: 1 });
    const gold22 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9160, isActive: true });
    return { userId, customer, supplier, chain, gold22 };
  });
  const owner = t.withIdentity({ subject: `${d.userId}|s` });
  const box = await owner.mutation(api.boxes.createNext, { boxNumber: 1, metal: "gold" });
  await owner.mutation(api.boxEntries.add, { boxId: box, productId: d.chain, metalPurityId: d.gold22, grossWeightMg: 20_000, netWeightMg: 20_000, pieces: 0 });
  const boxWeight = async () => (await owner.query(api.boxes.list, {})).find((b) => b._id === box)!.weightMg;
  const balance = async (id: string) => ((await t.run((ctx) => ctx.db.get(id as never))) as { currentBalancePaise?: number }).currentBalancePaise ?? 0;
  const productNames = async () => (await owner.query(api.products.list, {})).map((p) => p.name).sort();
  return { t, owner, box, boxWeight, balance, productNames, ...d };
}

describe("Orders: pick a saved item or type one", () => {
  it("a sale order and a purchase order take a typed item name", async () => {
    const f = await fixture();
    const order = await f.owner.mutation(api.sales.createEstimate, {
      documentType: "sales_order", customerId: f.customer, isGst: false, discountMode: "none", discountValue: 0, idempotencyKey: "so1",
      items: [
        { productId: f.chain, grossWeightMg: 5_000, stoneWeightMg: 0, ratePerGramPaise: 600_000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0 },
        { label: "Custom bangle", metalPurityId: f.gold22, grossWeightMg: 10_000, stoneWeightMg: 0, ratePerGramPaise: 600_000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0 },
      ],
    });
    const lines = await f.owner.query(api.sales.getItems, { saleId: order.saleId });
    expect(lines.map((l) => l.label)).toEqual(["Chain", "Custom bangle"]);
    // An order moves no stock.
    expect(await f.boxWeight()).toBe(20_000);

    await f.owner.mutation(api.purchases.createPurchaseOrder, {
      supplierId: f.supplier, idempotencyKey: "po1",
      items: [{ label: "Custom bangle", grossWeightMg: 10_000, stoneWeightMg: 0, ratePerGramPaise: 600_000, makingChargePaise: 0, stoneChargePaise: 0 }],
    });
    // The typed name is reused, not added twice.
    expect(await f.productNames()).toEqual(["Chain", "Custom bangle"]);
  });
});

describe("Returns with no invoice", () => {
  it("a sale return puts the typed item back in the box and credits the customer; deleting it undoes both", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.createManualReturn, {
      documentType: "sales_return", customerId: f.customer, idempotencyKey: "sr1",
      items: [{ label: "Old ring", metalPurityId: f.gold22, grossWeightMg: 4_000, netWeightMg: 3_800, pieces: 1, amountPaise: 2_280_000, boxId: f.box }],
    });
    expect(await f.boxWeight()).toBe(24_000);
    expect(await f.balance(f.customer)).toBe(-2_280_000);
    const doc = await f.t.run((ctx) => ctx.db.get(saleId));
    expect(doc).toMatchObject({ documentType: "sales_return", invoiceNumber: "SR-0001", totalPaise: 2_280_000 });
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "typo" });
    expect(await f.boxWeight()).toBe(20_000);
    expect(await f.balance(f.customer)).toBe(0);
  });

  it("a purchase return takes the item out of the box and reduces what the shop owes the supplier", async () => {
    const f = await fixture();
    const { purchaseId } = await f.owner.mutation(api.purchases.createManualPurchaseReturn, {
      supplierId: f.supplier, idempotencyKey: "pr1",
      items: [{ productId: f.chain, grossWeightMg: 5_000, netWeightMg: 5_000, pieces: 0, amountPaise: 3_000_000, boxId: f.box }],
    });
    expect(await f.boxWeight()).toBe(15_000);
    expect(await f.balance(f.supplier)).toBe(-3_000_000);
    await expect(f.owner.mutation(api.purchases.createManualPurchaseReturn, {
      supplierId: f.supplier, idempotencyKey: "pr2",
      items: [{ productId: f.chain, grossWeightMg: 50_000, netWeightMg: 50_000, pieces: 0, amountPaise: 1, boxId: f.box }],
    })).rejects.toThrow("Not enough");
    await f.owner.mutation(api.purchases.cancel, { purchaseId, reason: "typo" });
    expect(await f.boxWeight()).toBe(20_000);
    expect(await f.balance(f.supplier)).toBe(0);
  });
});

describe("client 2026-11-25: orders, challans and returns have the sale bill's fields and options", () => {
  it("a sale order prices Qty x price, making as ₹/g and %, line and bill discount and old-item deduction", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.createEstimate, {
      documentType: "sales_order", customerId: f.customer, isGst: false, idempotencyKey: "so-x",
      discountMode: "fixed", discountValue: 10_000, oldItemDeductionPaise: 50_000, oldItemDeductionNote: "old anklet",
      items: [
        // Fixed price: 3 × ₹200, no weight, ₹10 line discount.
        { productId: f.chain, description: "Ankle chain", metal: "gold", pieces: 3, unitPricePaise: 20_000, grossWeightMg: 0, stoneWeightMg: 0, ratePerGramPaise: 0, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0, lineDiscountPaise: 1_000 },
        // 10 g gross / 9 g net × ₹6,000 = ₹54,000; making ₹500/g × 9 g = ₹4,500.
        { productId: f.chain, grossWeightMg: 10_000, stoneWeightMg: 1_000, ratePerGramPaise: 600_000, wastageBasisPoints: 0, makingChargePaise: 0, makingChargeMode: "per_gram", makingChargeValue: 50_000, stoneChargePaise: 0 },
        // 5 g × ₹6,000 = ₹30,000; making 10% = ₹3,000.
        { productId: f.chain, grossWeightMg: 5_000, stoneWeightMg: 0, ratePerGramPaise: 600_000, wastageBasisPoints: 0, makingChargePaise: 0, makingChargeMode: "percent", makingChargeValue: 1_000, stoneChargePaise: 0 },
      ],
    });
    const doc = (await f.t.run((ctx) => ctx.db.get(saleId)))!;
    const subtotal = 59_000 + 5_850_000 + 3_300_000;
    expect(doc).toMatchObject({ subtotalPaise: subtotal, discountPaise: 10_000, oldItemDeductionPaise: 50_000, oldItemDeductionNote: "old anklet", totalPaise: subtotal - 60_000 });
    const lines = await f.owner.query(api.sales.getItems, { saleId });
    expect(lines[0]).toMatchObject({ label: "Ankle chain", metal: "gold", pieces: 3, unitPricePaise: 20_000, lineTotalPaise: 59_000 });
    expect(lines[1]).toMatchObject({ makingChargePaise: 450_000, makingChargeMode: "per_gram", netWeightMg: 9_000 });
    expect(lines[2]).toMatchObject({ makingChargePaise: 300_000, makingChargeMode: "percent" });
    // A weight line still needs its weight.
    await expect(f.owner.mutation(api.sales.createEstimate, {
      documentType: "delivery_challan", customerId: f.customer, isGst: false, discountMode: "none", discountValue: 0, idempotencyKey: "dc-x",
      items: [{ productId: f.chain, grossWeightMg: 0, stoneWeightMg: 0, ratePerGramPaise: 600_000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0 }],
    })).rejects.toThrow(/gross weight/);
  });

  it("a purchase order takes the same fields, a % discount and an old-item deduction, and keeps them on edit", async () => {
    const f = await fixture();
    const item = { label: "Chain", productId: f.chain, grossWeightMg: 10_000, stoneWeightMg: 0, ratePerGramPaise: 600_000, makingChargePaise: 0, makingChargeMode: "fixed" as const, makingChargeValue: 100_000, stoneChargePaise: 0 };
    const { purchaseId } = await f.owner.mutation(api.purchases.createPurchaseOrder, {
      supplierId: f.supplier, idempotencyKey: "po-x", items: [item], discountMode: "percent", discountValue: 1_000, oldItemDeductionPaise: 20_000,
    });
    // ₹60,000 + ₹1,000 making = ₹61,000; 10% off = ₹6,100; old item ₹200.
    expect(await f.t.run((ctx) => ctx.db.get(purchaseId))).toMatchObject({ subtotalPaise: 6_100_000, discountPaise: 610_000, oldItemDeductionPaise: 20_000, totalPaise: 5_470_000 });
    await f.owner.mutation(api.purchases.updatePurchaseOrder, { purchaseId, supplierId: f.supplier, items: [{ ...item, pieces: 2, unitPricePaise: 1_000_000, grossWeightMg: 0 }] });
    // 2 × ₹10,000 + ₹1,000 making, no discount now.
    expect(await f.t.run((ctx) => ctx.db.get(purchaseId))).toMatchObject({ subtotalPaise: 2_100_000, totalPaise: 2_100_000 });
    const { items } = await f.owner.query(api.purchases.getForEdit, { purchaseId });
    expect(items[0]).toMatchObject({ pieces: 2, unitPricePaise: 1_000_000, makingChargeMode: "fixed", makingChargeValue: 100_000 });
  });

  it("a return without invoice is priced from rate, making and discounts, and credits the party the total", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.createManualReturn, {
      documentType: "sales_return", customerId: f.customer, idempotencyKey: "sr-x", discountMode: "fixed", discountValue: 100_000, oldItemDeductionPaise: 0,
      // 4 g net × ₹6,000 = ₹24,000 + making ₹100/g = ₹400 − line discount ₹400 = ₹24,000; amount typed is ignored.
      items: [{ label: "Ring", metalPurityId: f.gold22, grossWeightMg: 4_000, netWeightMg: 4_000, pieces: 1, amountPaise: 1, ratePerGramPaise: 600_000, makingChargeMode: "per_gram", makingChargeValue: 10_000, lineDiscountPaise: 40_000, boxId: f.box }],
    });
    expect(await f.t.run((ctx) => ctx.db.get(saleId))).toMatchObject({ subtotalPaise: 2_400_000, discountPaise: 100_000, totalPaise: 2_300_000 });
    expect(await f.balance(f.customer)).toBe(-2_300_000);
    expect(await f.boxWeight()).toBe(24_000);

    const { purchaseId } = await f.owner.mutation(api.purchases.createManualPurchaseReturn, {
      supplierId: f.supplier, idempotencyKey: "pr-x", oldItemDeductionPaise: 5_000,
      // Fixed price, no weight: 1 × ₹300 (the box holds the one ring returned above).
      items: [{ label: "Ring", grossWeightMg: 0, netWeightMg: 0, pieces: 1, amountPaise: 0, unitPricePaise: 30_000, boxId: f.box }],
    });
    expect(await f.t.run((ctx) => ctx.db.get(purchaseId))).toMatchObject({ subtotalPaise: 30_000, oldItemDeductionPaise: 5_000, totalPaise: 25_000 });
    expect(await f.balance(f.supplier)).toBe(-25_000);
  });
});
