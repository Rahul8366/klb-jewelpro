import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAuthContext, type AuthContext } from "./lib/auth";

/**
 * Sale order handover: when the ordered piece reaches the customer, staff
 * mark the order "handed over" with a photo (e.g. the customer with the bill
 * or piece) and an optional note. The Owner / Admin opens it from the Sale
 * Orders list; orders they have not opened yet show as "New".
 */

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

async function companyOrder(ctx: QueryCtx | MutationCtx, auth: AuthContext, saleId: Id<"sales">) {
  const sale = await ctx.db.get(saleId);
  if (!sale || sale.deletedAt || sale.organizationId !== auth.organizationId || sale.documentType !== "sales_order") {
    throw new Error("Sale order not found");
  }
  return sale;
}

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAuthContext(ctx, { area: "sale", action: ["add", "edit"] });
    return await ctx.storage.generateUploadUrl();
  },
});

/** Staff (Sale Add or Edit) record that the order reached the customer, with a photo. */
export const markHandedOver = mutation({
  args: { saleId: v.id("sales"), photoStorageId: v.id("_storage"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "sale", action: ["add", "edit"] });
    const sale = await companyOrder(ctx, auth, args.saleId);
    if (sale.status !== "finalized") throw new Error("This order is cancelled.");
    if (sale.handedOverAt) throw new Error("This order is already marked as handed over.");
    const meta = await ctx.db.system.get(args.photoStorageId);
    if (!meta) throw new Error("Photo upload not found — please take the photo again.");
    if (!meta.contentType?.startsWith("image/") || meta.size > MAX_PHOTO_BYTES) {
      await ctx.storage.delete(args.photoStorageId);
      throw new Error("Upload a photo (JPG or PNG) under 10 MB.");
    }
    const now = Date.now();
    await ctx.db.patch(sale._id, {
      handedOverAt: now,
      handedOverByUserId: auth.userId,
      handoverPhotoStorageId: args.photoStorageId,
      handoverNote: args.note?.trim() || undefined,
      handoverSeenAt: undefined,
    });
    await ctx.db.insert("auditLogs", {
      organizationId: auth.organizationId, userId: auth.userId, action: "sales_order.handed_over",
      entityTable: "sales", entityId: sale._id, metadata: { invoiceNumber: sale.invoiceNumber }, createdAt: now,
    });
  },
});

/** The handover photo and details of one order. */
export const get = query({
  args: { saleId: v.id("sales") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "sale", action: "view" });
    const sale = await companyOrder(ctx, auth, args.saleId);
    if (!sale.handedOverAt) return null;
    const by = sale.handedOverByUserId ? await ctx.db.get(sale.handedOverByUserId) : null;
    const customer = await ctx.db.get(sale.customerId);
    return {
      invoiceNumber: sale.invoiceNumber,
      customerName: customer?.name ?? "—",
      handedOverAt: sale.handedOverAt,
      handedOverBy: by?.name ?? by?.email ?? "—",
      note: sale.handoverNote ?? "",
      photoUrl: sale.handoverPhotoStorageId ? await ctx.storage.getUrl(sale.handoverPhotoStorageId) : null,
      seenAt: sale.handoverSeenAt ?? null,
      verifiedAt: sale.handoverVerifiedAt ?? null,
      verifiedBy: sale.handoverVerifiedByUserId ? ((await ctx.db.get(sale.handoverVerifiedByUserId))?.name ?? "—") : null,
      billedInvoiceNumber: sale.convertedToSaleId ? ((await ctx.db.get(sale.convertedToSaleId))?.invoiceNumber ?? null) : null,
    };
  },
});

/** The Owner / Admin opened the handover: it is no longer "New". */
export const markSeen = mutation({
  args: { saleId: v.id("sales") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "sale", action: "view" });
    if (!auth.full) return;
    const sale = await companyOrder(ctx, auth, args.saleId);
    if (sale.handedOverAt && !sale.handoverSeenAt) await ctx.db.patch(sale._id, { handoverSeenAt: Date.now() });
  },
});

/** The Owner / Admin checked the photo and marks the handover a success: the order can now be billed. */
export const verify = mutation({
  args: { saleId: v.id("sales") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx); // Owner / Admin only
    const sale = await companyOrder(ctx, auth, args.saleId);
    if (!sale.handedOverAt) throw new Error("Staff have not marked this order as handed over yet.");
    if (sale.handoverVerifiedAt) return;
    const now = Date.now();
    await ctx.db.patch(sale._id, { handoverVerifiedAt: now, handoverVerifiedByUserId: auth.userId, handoverSeenAt: sale.handoverSeenAt ?? now });
    await ctx.db.insert("auditLogs", {
      organizationId: auth.organizationId, userId: auth.userId, action: "sales_order.handover_verified",
      entityTable: "sales", entityId: sale._id, metadata: { invoiceNumber: sale.invoiceNumber }, createdAt: now,
    });
  },
});

/** Owner / Admin undo a handover recorded by mistake (the photo is deleted). Not once the order is billed. */
export const undo = mutation({
  args: { saleId: v.id("sales") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx); // Owner / Admin only
    const sale = await companyOrder(ctx, auth, args.saleId);
    if (!sale.handedOverAt) return;
    if (sale.convertedToSaleId && (await ctx.db.get(sale.convertedToSaleId))?.deletedAt === undefined) throw new Error("This order is already billed; delete the bill first.");
    if (sale.handoverPhotoStorageId) await ctx.storage.delete(sale.handoverPhotoStorageId);
    await ctx.db.patch(sale._id, {
      handedOverAt: undefined, handedOverByUserId: undefined, handoverPhotoStorageId: undefined, handoverNote: undefined, handoverSeenAt: undefined,
      handoverVerifiedAt: undefined, handoverVerifiedByUserId: undefined,
    });
    await ctx.db.insert("auditLogs", {
      organizationId: auth.organizationId, userId: auth.userId, action: "sales_order.handover_undone",
      entityTable: "sales", entityId: sale._id, metadata: { invoiceNumber: sale.invoiceNumber }, createdAt: Date.now(),
    });
  },
});
