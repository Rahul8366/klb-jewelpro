/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** Daily Sales shop with Box 100 (gold, 1000 g, 100 pcs) and Box 200 (silver, empty). */
async function fixture() {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "NRK", companyType: "daily_sales", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    const customer = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const supplier = await ctx.db.insert("suppliers", { organizationId: org, name: "Wholesaler", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const product = await ctx.db.insert("products", { organizationId: org, name: "Gold chain", unit: "gram", isActive: true, createdAt: 1 });
    const gold22 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9166, isActive: true });
    const silver925 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "silver", label: "925", purityBasisPoints: 9250, isActive: true });
    return { userId, org, customer, supplier, product, gold22, silver925 };
  });
  const owner = t.withIdentity({ subject: `${data.userId}|s` });
  const box100 = await owner.mutation(api.boxes.createNext, { boxNumber: 100, metal: "gold", openingWeightMg: 1_000_000, openingPieces: 100, label: "Chains" });
  const box200 = await owner.mutation(api.boxes.createNext, { boxNumber: 200, metal: "silver" });
  const balance = async (boxId: Id<"boxes">) => {
    const box = (await owner.query(api.boxes.list, {})).find((b) => b._id === boxId)!;
    return { weightMg: box.weightMg, pieces: box.pieces };
  };
  return { t, owner, box100, box200, balance, ...data };
}
type F = Awaited<ReturnType<typeof fixture>>;

const boxLine = (f: F, over: Record<string, unknown> = {}) => ({
  boxId: f.box100,
  productId: f.product,
  metal: "gold" as const,
  metalPurityId: f.gold22,
  grossWeightMg: 10_000,
  netWeightMg: 9_000,
  pieces: 1,
  otherDeductionMg: 0,
  ratePerGramPaise: 600_000,
  wastageBasisPoints: 0,
  makingChargePaise: 0,
  stoneChargePaise: 0,
  ...over,
});
const billBody = (f: F, items: unknown[]) => ({
  customerId: f.customer, isGst: false, items: items as never, discountMode: "none" as const, discountValue: 0, payments: [],
});
const sale = (f: F, items: unknown[], key: string) => ({ ...billBody(f, items), idempotencyKey: key });

describe("box stock (weight pool)", () => {
  it("creates a box with opening weight and pieces, logged in the journal", async () => {
    const f = await fixture();
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    const moves = await f.owner.query(api.boxes.movements, { boxId: f.box100 });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ direction: "in", netWeightMg: 1_000_000, quantity: 100, sourceTable: "box_opening" });
  });

  it("sale deducts the gross weight from the box and bills the net weight (client example)", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { makingChargeMode: "per_gram", makingChargeValue: 50_000 })], "s1"));
    // 10 g gross / 9 g net sold from Box 100: the 10 g gross leaves → 990 g, 99 pcs left.
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 99 });
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    const item = invoice.items[0];
    expect(item).toMatchObject({ boxNumber: 100, metal: "gold", grossWeightMg: 10_000, netWeightMg: 9_000, stockWeightMg: 10_000, label: "Gold chain" });
    // Metal 9 g × ₹6,000 = ₹54,000; making ₹500/g × 9 g = ₹4,500.
    expect(item.makingChargePaise).toBe(450_000);
    expect(invoice.sale.totalPaise).toBe(5_400_000 + 450_000);
  });

  it("client example: a 10 g box item sold as 8 g net takes the 10 g gross out of the box, and editing the bill never doubles the dashboard", async () => {
    const f = await fixture();
    const today = async () => (await f.owner.query(api.dashboard.getSoldPeriods, {})).today;
    const line = boxLine(f, { grossWeightMg: 10_000, netWeightMg: 8_000, pieces: 0 });
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [line], "c8"));
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 100 });
    const first = await today();
    expect(first).toMatchObject({ bills: 1, goldNetMg: 8_000 });
    // Edit twice: stock and the dashboard must still count the bill once.
    for (let i = 0; i < 2; i++) await f.owner.mutation(api.sales.update, { ...billBody(f, [line]), saleId, billDate: Date.now() });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 100 });
    expect(await today()).toMatchObject({ bills: 1, amountPaise: first.amountPaise, goldNetMg: 8_000 });
  });

  it("client 2026-11-24: Qty defaults to 1 and prints, but a weight-only box keeps 0 pcs (sale, edit, cancel)", async () => {
    const f = await fixture();
    const box300 = await f.owner.mutation(api.boxes.createNext, { boxNumber: 300, metal: "gold", openingWeightMg: 500_000 });
    const { pieces: _omit, ...noQty } = boxLine(f, { boxId: box300 });
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [noQty], "q1"));
    expect((await f.owner.query(api.sales.getInvoiceData, { saleId })).items[0].pieces).toBe(1);
    expect(await f.balance(box300)).toEqual({ weightMg: 490_000, pieces: 0 });
    await f.owner.mutation(api.sales.update, { ...billBody(f, [boxLine(f, { boxId: box300, pieces: 2 })]), saleId, billDate: Date.now() });
    expect((await f.owner.query(api.sales.getInvoiceData, { saleId })).items[0].pieces).toBe(2);
    expect(await f.balance(box300)).toEqual({ weightMg: 490_000, pieces: 0 });
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "mistake" });
    expect(await f.balance(box300)).toEqual({ weightMg: 500_000, pieces: 0 });
    // A box that counts pieces still gives them up.
    await f.owner.mutation(api.sales.create, sale(f, [noQty].map((l) => ({ ...l, boxId: f.box100 })), "q2"));
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 99 });
  });

  it("client 2026-11-25: a fixed-price item (ankle chain ₹200) sells by Qty × price with no weight", async () => {
    const f = await fixture();
    const line = boxLine(f, { grossWeightMg: 0, netWeightMg: 0, pieces: 3, unitPricePaise: 20_000, ratePerGramPaise: 0 });
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [line], "fp1"));
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.sale.totalPaise).toBe(60_000);
    // Only the pieces leave the box; its weight is untouched.
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 97 });
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "mistake" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    // Without a price per piece the weight is still required.
    await expect(f.owner.mutation(api.sales.create, sale(f, [{ ...line, unitPricePaise: undefined, ratePerGramPaise: 600_000 }], "fp2"))).rejects.toThrow(/gross weight/);
  });

  it("supports making charge as a percentage and line discount", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { makingChargeMode: "percent", makingChargeValue: 1000, lineDiscountPaise: 40_000 })], "s-pct"));
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.items[0].makingChargePaise).toBe(540_000); // 10% of ₹54,000
    expect(invoice.sale.totalPaise).toBe(5_400_000 + 540_000 - 40_000);
  });

  it("cancelling the bill puts the exact weight and pieces back once", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "s2"));
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "mistake" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    await expect(f.owner.mutation(api.sales.cancel, { saleId, reason: "again" })).rejects.toThrow();
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
  });

  it("restoring a deleted bill books it again: stock, payments and customer balance come back", async () => {
    const f = await fixture();
    const customerBalance = async () => (await f.t.run((ctx) => ctx.db.get(f.customer)))!.currentBalancePaise ?? 0;
    const body = { ...sale(f, [boxLine(f, { makingChargeMode: "per_gram", makingChargeValue: 50_000 })], "r1"), payments: [{ mode: "upi" as const, amountPaise: 1_000_000 }] };
    const { saleId } = await f.owner.mutation(api.sales.create, body);
    const before = await f.owner.query(api.sales.getInvoiceData, { saleId });
    const balanceBefore = await customerBalance();
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "mistake" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });

    expect(await f.owner.mutation(api.sales.restore, { saleId })).toEqual({ invoiceNumber: before.sale.invoiceNumber, renumbered: false });
    const after = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(after.sale).toMatchObject({ status: "finalized", totalPaise: before.sale.totalPaise, amountPaidPaise: 1_000_000, invoiceNumber: before.sale.invoiceNumber });
    expect(after.sale.deletedAt).toBeUndefined();
    expect(after.items).toHaveLength(1);
    expect(after.payments.map((p) => [p.mode, p.amountPaise])).toEqual([["upi", 1_000_000]]);
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 99 });
    expect(await customerBalance()).toBe(balanceBefore);
    // Restored once only; it can be deleted again normally.
    await expect(f.owner.mutation(api.sales.restore, { saleId })).rejects.toThrow("not deleted");
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "again" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
  });

  it("a restored bill whose number was reused gets the next number", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "n1"));
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "mistake" });
    // The deleted last bill's number goes to the next bill.
    const { saleId: next } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "n2"));
    const nextNumber = (await f.owner.query(api.sales.getInvoiceData, { saleId: next })).sale.invoiceNumber;
    const { invoiceNumber, renumbered } = await f.owner.mutation(api.sales.restore, { saleId });
    expect(renumbered).toBe(true);
    expect(Number(invoiceNumber)).toBe(Number(nextNumber) + 1);
  });

  it("editing a bill applies only the net change, and a retried save never deducts twice", async () => {
    const f = await fixture();
    const args = sale(f, [boxLine(f)], "s3");
    const { saleId } = await f.owner.mutation(api.sales.create, args);
    await f.owner.mutation(api.sales.create, args); // same idempotency key
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 99 });
    await f.owner.mutation(api.sales.update, { ...billBody(f, [boxLine(f, { grossWeightMg: 12_500, netWeightMg: 12_000, pieces: 2 })]), saleId, billDate: Date.now() });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 987_500, pieces: 98 });
  });

  it("rejects net > gross, the wrong metal's box, and overselling", async () => {
    const f = await fixture();
    await expect(f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { netWeightMg: 11_000 })], "e1"))).rejects.toThrow("cannot be more than its gross");
    await expect(f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { metal: "silver", metalPurityId: f.silver925 })], "e2"))).rejects.toThrow("holds Gold");
    await expect(f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { grossWeightMg: 1_000_001, netWeightMg: 1_000_001 })], "e3"))).rejects.toThrow("Not enough stock in Box 100");
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
  });

  it("a typed description with no item picked creates the item", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { productId: undefined, label: "Fancy Bangle" })], "s4"));
    const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
    expect(invoice.items[0].label).toBe("Fancy Bangle");
    expect((await f.owner.query(api.products.list, {})).some((p) => p.name === "Fancy Bangle")).toBe(true);
  });

  it("sales return puts weight back into the chosen box; the invoice can't be cancelled until the return is", async () => {
    const f = await fixture();
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "s5"));
    const [line] = await f.owner.query(api.sales.listReturnableItems, { saleId });
    const { saleId: returnId } = await f.owner.mutation(api.sales.createReturn, {
      documentType: "sales_return", originalSaleId: saleId, saleItemIds: [line._id], boxAssignments: [{ saleItemId: line._id, boxId: f.box100 }], idempotencyKey: "r1",
    });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    expect(await f.owner.query(api.sales.listReturnableItems, { saleId })).toHaveLength(0);
    await expect(f.owner.mutation(api.sales.cancel, { saleId, reason: "x" })).rejects.toThrow("was returned");
    await f.owner.mutation(api.sales.cancel, { saleId: returnId, reason: "undo return" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 990_000, pieces: 99 });
    expect(await f.owner.query(api.sales.listReturnableItems, { saleId })).toHaveLength(1);
  });
});

describe("purchase into boxes", () => {
  const purchaseLine = (f: F, over: Record<string, unknown> = {}) => ({
    productId: f.product, boxId: f.box100, metal: "gold" as const, metalPurityId: f.gold22, pieces: 5, label: "Chain",
    grossWeightMg: 25_500, stoneWeightMg: 500, ratePerGramPaise: 680_000, makingChargePaise: 0, stoneChargePaise: 0, ...over,
  });
  const purchaseBody = (f: F, items: unknown[]) => ({ supplierId: f.supplier, items: items as never, gstBasisPoints: 0, amountPaidPaise: 0 });
  const purchase = (f: F, items: unknown[], key: string) => ({ ...purchaseBody(f, items), idempotencyKey: key });

  it("client 2026-11-25: a fixed-price item is bought by Qty × price with no weight", async () => {
    const f = await fixture();
    const { purchaseId } = await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f, { grossWeightMg: 0, stoneWeightMg: 0, pieces: 4, unitPricePaise: 15_000, ratePerGramPaise: 0 })], "pfp"));
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 104 });
    const bill = await f.t.run((ctx) => ctx.db.get(purchaseId));
    expect(bill?.totalPaise).toBe(60_000);
    await expect(f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f, { grossWeightMg: 0, stoneWeightMg: 0 })], "pfp2"))).rejects.toThrow(/Gross weight/);
  });

  it("adds gross weight and pieces to the receiving box and removes them on cancel", async () => {
    const f = await fixture();
    const { purchaseId } = await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f)], "p1"));
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_025_500, pieces: 105 });
    await f.owner.mutation(api.purchases.cancel, { purchaseId, reason: "wrong" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    // The deleted bill stays visible in the purchase list (marked Deleted) with its items.
    expect(await f.owner.query(api.purchases.list, {})).toHaveLength(0);
    expect(await f.owner.query(api.purchases.list, { includeDeleted: true })).toMatchObject([{ status: "cancelled", cancelReason: "wrong" }]);
    expect(await f.owner.query(api.purchases.getItems, { purchaseId })).toHaveLength(1);
    // Restore books it again: the stock comes back into the box.
    await f.owner.mutation(api.purchases.restore, { purchaseId });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_025_500, pieces: 105 });
    expect(await f.owner.query(api.purchases.list, {})).toMatchObject([{ status: "finalized" }]);
  });

  it("restoring a GST purchase keeps its GST, payments and supplier balance", async () => {
    const f = await fixture();
    const supplierBalance = async () => (await f.t.run((ctx) => ctx.db.get(f.supplier)))!.currentBalancePaise ?? 0;
    const body = { ...purchase(f, [purchaseLine(f)], "g1"), gstBasisPoints: 300, roundOff: true, payments: [{ mode: "cash" as const, amountPaise: 500_000 }], amountPaidPaise: 500_000 };
    await f.t.run(async (ctx) => {
      const org = (await ctx.db.query("organizations").first())!;
      await ctx.db.patch(org._id, { companyType: "gst" });
    });
    const { purchaseId } = await f.owner.mutation(api.purchases.create, body);
    const before = (await f.t.run((ctx) => ctx.db.get(purchaseId)))!;
    const balanceBefore = await supplierBalance();
    await f.owner.mutation(api.purchases.cancel, { purchaseId, reason: "wrong" });
    await f.owner.mutation(api.purchases.restore, { purchaseId });
    const after = (await f.t.run((ctx) => ctx.db.get(purchaseId)))!;
    expect(after).toMatchObject({ status: "finalized", subtotalPaise: before.subtotalPaise, taxPaise: before.taxPaise, totalPaise: before.totalPaise, amountPaidPaise: 500_000, invoiceNumber: before.invoiceNumber });
    expect(await supplierBalance()).toBe(balanceBefore);
  });

  it("numbers purchase bills as plain serials like sales bills: 0001, 0002, …", async () => {
    const f = await fixture();
    const numbers = [];
    for (const key of ["n1", "n2", "n3"]) {
      const { purchaseId } = await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f)], key));
      numbers.push((await f.t.run((ctx) => ctx.db.get(purchaseId)))!.invoiceNumber);
    }
    expect(numbers).toEqual(["0001", "0002", "0003"]);
  });

  it("bill numbers continue from the last live bill: deleting the last bill gives its number to the next one", async () => {
    const f = await fixture();
    const numberOf = async (saleId: Id<"sales">) => (await f.t.run((ctx) => ctx.db.get(saleId)))!.invoiceNumber;
    const ids = [];
    for (const key of ["b1", "b2", "b3"]) ids.push((await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], key))).saleId);
    expect(await Promise.all(ids.map(numberOf))).toEqual(["0001", "0002", "0003"]);
    await f.owner.mutation(api.sales.cancel, { saleId: ids[2], reason: "mistake" });
    const again = (await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "b4"))).saleId;
    expect(await numberOf(again)).toBe("0003");
    // A bill deleted in the middle keeps the series going after the last one.
    await f.owner.mutation(api.sales.cancel, { saleId: ids[0], reason: "mistake" });
    expect(await numberOf((await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "b5"))).saleId)).toBe("0004");
  });

  it("purchase numbers reuse the number of a deleted last bill", async () => {
    const f = await fixture();
    const first = (await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f)], "q1"))).purchaseId;
    const second = (await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f)], "q2"))).purchaseId;
    await f.owner.mutation(api.purchases.cancel, { purchaseId: second, reason: "wrong" });
    const third = (await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f)], "q3"))).purchaseId;
    const numbers = await f.t.run(async (ctx) => [(await ctx.db.get(first))!.invoiceNumber, (await ctx.db.get(third))!.invoiceNumber]);
    expect(numbers).toEqual(["0001", "0002"]);
  });

  it("refuses gold into a silver box", async () => {
    const f = await fixture();
    await expect(f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f, { boxId: f.box200 })], "p2"))).rejects.toThrow("holds Silver");
  });

  it("can be edited after part of the box was sold, as long as the box stays above zero", async () => {
    const f = await fixture();
    const { purchaseId } = await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f, { boxId: f.box200, metal: "silver", metalPurityId: f.silver925 })], "p3"));
    await f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { boxId: f.box200, metal: "silver", metalPurityId: f.silver925 })], "s6"));
    expect(await f.balance(f.box200)).toEqual({ weightMg: 15_500, pieces: 4 });
    const edit = purchaseBody(f, [purchaseLine(f, { boxId: f.box200, metal: "silver", metalPurityId: f.silver925, ratePerGramPaise: 9_000 })]);
    await f.owner.mutation(api.purchases.update, { ...edit, purchaseId, billDate: Date.now() });
    expect(await f.balance(f.box200)).toEqual({ weightMg: 15_500, pieces: 4 });
    const shrink = purchaseBody(f, [purchaseLine(f, { boxId: f.box200, metal: "silver", metalPurityId: f.silver925, grossWeightMg: 5_000, stoneWeightMg: 0 })]);
    await expect(f.owner.mutation(api.purchases.update, { ...shrink, purchaseId, billDate: Date.now() })).rejects.toThrow("below zero");
  });

  it("purchase return takes the line's weight out of its box once", async () => {
    const f = await fixture();
    const { purchaseId } = await f.owner.mutation(api.purchases.create, purchase(f, [purchaseLine(f)], "p4"));
    const [line] = await f.owner.query(api.purchases.listReturnableItems, { purchaseId });
    await f.owner.mutation(api.purchases.createPurchaseReturn, { originalPurchaseId: purchaseId, purchaseItemIds: [line._id], idempotencyKey: "pr1" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    expect(await f.owner.query(api.purchases.listReturnableItems, { purchaseId })).toHaveLength(0);
  });
});

describe("stock operations", () => {
  it("adjusts with a reason and transfers between boxes of the same metal", async () => {
    const f = await fixture();
    await f.owner.mutation(api.stockAdjustments.adjustBox, { boxId: f.box100, addWeightMg: 50_000, deductWeightMg: 20_000, addPieces: 2, deductPieces: 1, reason: "Audit" });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_030_000, pieces: 101 });
    await expect(f.owner.mutation(api.stockAdjustments.adjustBox, { boxId: f.box100, addWeightMg: 0, deductWeightMg: 2_000_000, addPieces: 0, deductPieces: 0, reason: "x" })).rejects.toThrow("Not enough stock");

    const box101 = await f.owner.mutation(api.boxes.createNext, { boxNumber: 101, metal: "gold" });
    await f.owner.mutation(api.boxes.transferStock, { fromBoxId: f.box100, toBoxId: box101, weightMg: 30_000, pieces: 1 });
    expect(await f.balance(f.box100)).toEqual({ weightMg: 1_000_000, pieces: 100 });
    expect(await f.balance(box101)).toEqual({ weightMg: 30_000, pieces: 1 });
    await expect(f.owner.mutation(api.boxes.transferStock, { fromBoxId: f.box100, toBoxId: f.box200, weightMg: 1_000, pieces: 0 })).rejects.toThrow("holds Silver");
  });

  it("client 2026-11-25: a box made by mistake deletes even with opening stock; a box on a live bill does not", async () => {
    const f = await fixture();
    // Mistake box: opening stock and an adjustment, no bills — it goes, and its stock is written off in the journal.
    const mistake = await f.owner.mutation(api.boxes.createNext, { boxNumber: 150, metal: "gold", openingWeightMg: 5_000, openingPieces: 2 });
    await f.owner.mutation(api.boxEntries.add, { boxId: mistake, productId: f.product, grossWeightMg: 3_000, netWeightMg: 3_000, pieces: 1 });
    await f.owner.mutation(api.stockAdjustments.adjustBox, { boxId: mistake, addWeightMg: 1_000, deductWeightMg: 0, addPieces: 0, deductPieces: 0, reason: "typo" });
    await f.owner.mutation(api.dataManagement.remove, { table: "boxes", id: mistake });
    expect((await f.owner.query(api.boxes.list, {})).some((b) => b._id === mistake)).toBe(false);
    const after = await f.t.run(async (ctx) => ({
      box: await ctx.db.get(mistake),
      entries: await ctx.db.query("boxEntries").withIndex("by_box", (q) => q.eq("boxId", mistake)).collect(),
      written: await ctx.db.query("stockMovements").withIndex("by_box", (q) => q.eq("boxId", mistake)).filter((q) => q.eq(q.field("sourceTable"), "box_delete")).collect(),
    }));
    expect(after.box).toMatchObject({ weightMg: 0, pieces: 0, isActive: false });
    expect(after.box?.deletedAt).toBeTypeOf("number");
    expect(after.entries.every((e) => e.deletedAt && e.weightMg === 0 && e.pieces === 0)).toBe(true);
    expect(after.written.reduce((sum, m) => sum + m.netWeightMg, 0)).toBe(9_000);
    // Its number is free again.
    await f.owner.mutation(api.boxes.createNext, { boxNumber: 150, metal: "gold" });

    // A box on a live sale bill stays; once that bill is cancelled the box can go.
    const { saleId } = await f.owner.mutation(api.sales.create, sale(f, [boxLine(f)], "del1"));
    await expect(f.owner.mutation(api.dataManagement.remove, { table: "boxes", id: f.box100 })).rejects.toThrow(/used on sale bill/);
    await f.owner.mutation(api.sales.cancel, { saleId, reason: "mistake" });
    await f.owner.mutation(api.dataManagement.remove, { table: "boxes", id: f.box100 });
    await f.owner.mutation(api.dataManagement.remove, { table: "boxes", id: f.box200 });
  });

  it("an old box of separate pieces starts from the pieces' gross weight", async () => {
    const f = await fixture();
    const legacy = await f.t.run(async (ctx) => {
      const box = await ctx.db.insert("boxes", { organizationId: f.org, boxNumber: 300, itemCount: 2, isActive: true, createdAt: 1 });
      for (const grossWeightMg of [4_000, 6_000]) {
        await ctx.db.insert("boxItems", { organizationId: f.org, boxId: box, productId: f.product, label: "Ring", grossWeightMg, stoneWeightMg: 0, netWeightMg: grossWeightMg, status: "in_stock", createdAt: 1 });
      }
      return box;
    });
    expect(await f.balance(legacy)).toEqual({ weightMg: 10_000, pieces: 2 });
    await f.owner.mutation(api.sales.create, sale(f, [boxLine(f, { boxId: legacy, grossWeightMg: 3_000, netWeightMg: 3_000 })], "s7"));
    expect(await f.balance(legacy)).toEqual({ weightMg: 7_000, pieces: 1 });
  });
});
