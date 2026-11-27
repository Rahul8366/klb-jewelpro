import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAuthContext } from "./lib/auth";
import { stockHistory, stockQty, stockValuePaise, UNIT_LABEL, ZERO } from "./lib/stockHistory";

/**
 * Item-wise stock for the active company: each item's box stock (from the
 * stock journal) plus, in GST companies, loose item stock (productStock). Value = purchase
 * price × stock (per gram for gram/kg items, per piece otherwise).
 * `asOf` (end of that day, ms) gives the stock as it stood then instead of today's.
 */
export const itemStock = query({
  args: { asOf: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [products, categories, history] = await Promise.all([
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("stockCategories").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      stockHistory(ctx, org),
    ]);
    const stock = args.asOf === undefined ? history.current : history.stockAt(args.asOf);
    const categoryName = new Map(categories.map((c) => [String(c._id), c.name]));
    return products
      .filter((p) => !p.deletedAt && p.itemType !== "service")
      .map((p) => {
        const s = stock.get(String(p._id)) ?? ZERO;
        return {
          id: String(p._id),
          name: p.name,
          code: p.sku ?? "",
          category: p.stockCategoryId ? (categoryName.get(String(p.stockCategoryId)) ?? "—") : "Uncategorised",
          location: p.location ?? "",
          unit: UNIT_LABEL[p.unit],
          qty: stockQty(p, s),
          weightMg: s.weightMg,
          pieces: s.pieces,
          salePricePaise: p.salePricePaise ?? null,
          purchasePricePaise: p.purchasePricePaise ?? null,
          valuePaise: p.purchasePricePaise === undefined ? null : stockValuePaise(p, s),
          minStockMg: p.reorderLevelMg ?? null,
          isLow: p.reorderLevelMg !== undefined && s.weightMg < p.reorderLevelMg,
          isActive: p.isActive,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});
