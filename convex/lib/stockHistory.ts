import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { boxStockByProduct, type BoxBalance } from "./boxStock";
import { isGstCompanyType } from "./itemStock";

/**
 * Item stock at any past moment, for the stock-based reports (Stock Summary
 * "as of", Stock Detail, Item Detail, Item-wise Profit & Loss opening and
 * closing stock).
 *
 * Today's stock is exactly what the Stock Summary shows (box stock from the
 * stock journal plus, in GST companies, loose item stock). Stock at time T is
 * today's stock minus every journal movement after T, so it agrees with the
 * live figure even for items whose opening stock predates the journal.
 */

export type Movement = Doc<"stockMovements"> & { productId: Id<"products"> };

export async function stockHistory(ctx: QueryCtx, org: Id<"organizations">) {
  const company = await ctx.db.get(org);
  const gst = isGstCompanyType(company?.companyType);
  const [current, itemRows, all] = await Promise.all([
    boxStockByProduct(ctx, org),
    gst ? ctx.db.query("productStock").withIndex("by_org", (q) => q.eq("organizationId", org)).collect() : Promise.resolve([]),
    ctx.db.query("stockMovements").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
  ]);
  for (const r of itemRows) {
    const s = current.get(String(r.productId)) ?? { weightMg: 0, pieces: 0 };
    current.set(String(r.productId), { weightMg: s.weightMg + r.weightMg, pieces: s.pieces + r.pieces });
  }
  // The same movements that make up today's figure: box rows, and item-stock rows in GST companies.
  const movements = all
    .filter((m): m is Movement => m.deletedAt === undefined && m.productId !== undefined && (m.boxId !== undefined || gst))
    .sort((a, b) => a.createdAt - b.createdAt);

  /** Every item's stock at the end of `at` (ms). */
  function stockAt(at: number) {
    const out = new Map<string, BoxBalance>([...current].map(([k, v]) => [k, { ...v }]));
    for (let i = movements.length - 1; i >= 0 && movements[i].createdAt > at; i--) {
      const m = movements[i];
      const row = out.get(String(m.productId)) ?? { weightMg: 0, pieces: 0 };
      const sign = m.direction === "in" ? 1 : -1;
      row.weightMg -= sign * m.netWeightMg;
      row.pieces -= sign * m.quantity;
      out.set(String(m.productId), row);
    }
    return out;
  }

  return { current, movements, stockAt };
}

export const ZERO: BoxBalance = { weightMg: 0, pieces: 0 };

/** Whether the item is counted by weight (gram / kg) rather than pieces. */
export const byWeight = (p: Pick<Doc<"products">, "unit">) => p.unit === "gram" || p.unit === "kilogram";

/** Stock quantity in the item's own unit: grams, kilograms, or pieces. */
export function stockQty(p: Pick<Doc<"products">, "unit">, b: BoxBalance) {
  if (p.unit === "gram") return b.weightMg / 1000;
  if (p.unit === "kilogram") return b.weightMg / 1_000_000;
  return b.pieces;
}

export const UNIT_LABEL: Record<Doc<"products">["unit"], string> = { gram: "g", kilogram: "kg", piece: "pcs", carat: "pcs" };

/** Stock value at the item's purchase price (per gram / kg / piece), or 0 with no price. */
export function stockValuePaise(p: Pick<Doc<"products">, "unit" | "purchasePricePaise">, b: BoxBalance) {
  const price = p.purchasePricePaise;
  if (price === undefined) return 0;
  return Math.round(price * stockQty(p, b));
}

/** What kind of change a stock journal row is, for Stock Detail / Item Detail. */
export function movementKind(sourceTable: string): "sale" | "purchase" | "adjustment" {
  if (sourceTable === "sales") return "sale";
  if (sourceTable === "purchases") return "purchase";
  return "adjustment";
}
