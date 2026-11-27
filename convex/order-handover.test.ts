/// <reference types="vite/client" />
import { expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** A shop with an Owner, a billing staff login and one sale order SO-1. */
async function setup() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { name: "Owner" });
    const staff = await ctx.db.insert("users", { name: "Ravi" });
    const org = await ctx.db.insert("organizations", { name: "Shop", createdAt: 1 });
    const branchId = await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId: owner, organizationId: org, branchId, role: "owner", status: "active", createdAt: 1 });
    await ctx.db.insert("memberships", { userId: staff, organizationId: org, branchId, role: "billing_operator", status: "active", createdAt: 1 });
    await ctx.db.insert("currentOrganizations", { userId: staff, organizationId: org, updatedAt: 1 });
    const customerId = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "regular", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const orderId = await ctx.db.insert("sales", { organizationId: org, branchId, customerId, documentType: "sales_order", invoiceNumber: "SO-1", status: "finalized", isGst: false, subtotalPaise: 10_000, discountPaise: 0, taxPaise: 0, roundOffPaise: 0, totalPaise: 10_000, amountPaidPaise: 0, idempotencyKey: "so1", createdByUserId: owner, createdAt: 2 });
    const billId = await ctx.db.insert("sales", { organizationId: org, branchId, customerId, documentType: "sales_invoice", invoiceNumber: "INV-7", status: "finalized", isGst: false, subtotalPaise: 10_000, discountPaise: 0, taxPaise: 0, roundOffPaise: 0, totalPaise: 10_000, amountPaidPaise: 0, idempotencyKey: "b7", createdByUserId: owner, createdAt: 3 });
    return { owner, staff, orderId, billId, customerId };
  });
  const photo = () => t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })));
  return { t, ...d, photo, ownerLogin: t.withIdentity({ subject: `${d.owner}|s` }), staffLogin: t.withIdentity({ subject: `${d.staff}|s` }) };
}

const orderRow = async (login: { query: (...a: never[]) => unknown }, f: Awaited<ReturnType<typeof setup>>) =>
  (await f.ownerLogin.query(api.sales.listByDocumentType, { documentType: "sales_order" })).find((r) => r._id === f.orderId)!;

it("staff hand over with a photo, the owner sees it as new, marks it a success, then it can be billed", async () => {
  const f = await setup();
  const ask = (pid: Awaited<ReturnType<typeof f.photo>>) => f.staffLogin.mutation(api.orderHandover.markHandedOver, { saleId: f.orderId, photoStorageId: pid, note: " At home " });

  await ask(await f.photo());
  await expect(ask(await f.photo())).rejects.toThrow(/already/);

  const seen = await f.ownerLogin.query(api.orderHandover.get, { saleId: f.orderId });
  expect(seen).toMatchObject({ invoiceNumber: "SO-1", customerName: "Asha", handedOverBy: "Ravi", note: "At home", seenAt: null, verifiedAt: null });
  expect(seen?.photoUrl).toBeTruthy();

  // Staff opening it does not clear "New"; the Owner opening it does.
  await f.staffLogin.mutation(api.orderHandover.markSeen, { saleId: f.orderId });
  expect((await orderRow(f.ownerLogin, f)).handoverSeenAt).toBeUndefined();
  await f.ownerLogin.mutation(api.orderHandover.markSeen, { saleId: f.orderId });
  expect((await orderRow(f.ownerLogin, f)).handoverSeenAt).toBeDefined();

  // Not billable before the Owner marks it a success; staff cannot mark it.
  await expect(
    f.ownerLogin.mutation(api.sales.create, { customerId: f.customerId, isGst: false, items: [], discountMode: "none", discountValue: 0, payments: [], idempotencyKey: "x", fromOrderId: f.orderId }),
  ).rejects.toThrow(/not marked/);
  await expect(f.staffLogin.mutation(api.orderHandover.verify, { saleId: f.orderId })).rejects.toThrow(/Owner or Admin/i);
  await f.ownerLogin.mutation(api.orderHandover.verify, { saleId: f.orderId });
  expect((await f.ownerLogin.query(api.orderHandover.get, { saleId: f.orderId }))?.verifiedBy).toBe("Owner");

  // Once billed: shows the bill, cannot be billed again or undone; deleting the bill frees it.
  await f.t.run((ctx) => ctx.db.patch(f.orderId, { convertedToSaleId: f.billId }));
  expect((await orderRow(f.ownerLogin, f)).billedInvoiceNumber).toBe("INV-7");
  await expect(
    f.ownerLogin.mutation(api.sales.create, { customerId: f.customerId, isGst: false, items: [], discountMode: "none", discountValue: 0, payments: [], idempotencyKey: "y", fromOrderId: f.orderId }),
  ).rejects.toThrow(/already billed/);
  await expect(f.ownerLogin.mutation(api.orderHandover.undo, { saleId: f.orderId })).rejects.toThrow(/already billed/);
  await f.t.run((ctx) => ctx.db.patch(f.billId, { deletedAt: 9 }));
  expect((await orderRow(f.ownerLogin, f)).billedInvoiceNumber).toBeNull();
});

it("a wrong handover can be removed by the owner, and only photos are accepted", async () => {
  const f = await setup();
  const pdf = await f.t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "application/pdf" })));
  await expect(f.staffLogin.mutation(api.orderHandover.markHandedOver, { saleId: f.orderId, photoStorageId: pdf })).rejects.toThrow(/photo/);

  await f.staffLogin.mutation(api.orderHandover.markHandedOver, { saleId: f.orderId, photoStorageId: await f.photo() });
  await f.ownerLogin.mutation(api.orderHandover.undo, { saleId: f.orderId });
  expect(await f.ownerLogin.query(api.orderHandover.get, { saleId: f.orderId })).toBeNull();
  // A normal bill is not a sale order.
  await expect(f.staffLogin.mutation(api.orderHandover.markHandedOver, { saleId: f.billId, photoStorageId: await f.photo() })).rejects.toThrow(/not found/);
});
