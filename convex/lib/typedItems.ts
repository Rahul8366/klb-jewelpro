import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { readPreferences } from "../appPreferences";

/**
 * Orders and returns let staff pick a saved item or type one in. A typed name
 * reuses the item of that name, or adds it to the Item List (like New Bill does),
 * unless Settings → "Block new items from transactions" is on.
 */
export async function itemResolver(ctx: MutationCtx, organizationId: Id<"organizations">) {
  const prefs = await readPreferences(ctx, organizationId);
  let byName: Map<string, Doc<"products">> | null = null;
  return async (line: { productId?: Id<"products">; label?: string; metalPurityId?: Id<"metalPurities"> }) => {
    if (line.productId) {
      const product = await ctx.db.get(line.productId);
      if (!product || product.deletedAt || product.organizationId !== organizationId) throw new Error("Item not found");
      return product;
    }
    const name = line.label?.trim().slice(0, 80);
    if (!name) throw new Error("Choose or type the item on every line.");
    if (!byName) {
      const all = await ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", organizationId))
        .filter((q) => q.eq(q.field("deletedAt"), undefined)).collect();
      byName = new Map(all.map((p) => [p.name.trim().toLowerCase(), p]));
    }
    const existing = byName.get(name.toLowerCase());
    if (existing) return existing;
    if (prefs.blockNewItemsFromTxn) throw new Error(`"${name}" is not in the Item List. Add it under Items first — new items from transactions are turned off in Settings.`);
    const id = await ctx.db.insert("products", { organizationId, name, unit: "gram", metalPurityId: line.metalPurityId, isActive: true, createdAt: Date.now() });
    const product = (await ctx.db.get(id))!;
    byName.set(name.toLowerCase(), product);
    return product;
  };
}

/** Checks a typed return line's weights and amount. */
export function checkTypedLine(line: { grossWeightMg: number; netWeightMg: number; pieces: number; amountPaise: number }, label: string) {
  if (!Number.isSafeInteger(line.grossWeightMg) || line.grossWeightMg <= 0) throw new Error(`Enter the gross weight for "${label}".`);
  if (!Number.isSafeInteger(line.netWeightMg) || line.netWeightMg <= 0 || line.netWeightMg > line.grossWeightMg) throw new Error(`Net weight of "${label}" must be more than zero and not more than its gross weight.`);
  if (!Number.isSafeInteger(line.pieces) || line.pieces < 0) throw new Error(`Pieces for "${label}" must be 0 or more.`);
  if (!Number.isSafeInteger(line.amountPaise) || line.amountPaise < 0) throw new Error(`Amount for "${label}" must be zero or more.`);
}

/** Rate per gram (paise) that gives this amount for this net weight. */
export function ratePerGramFor(amountPaise: number, netWeightMg: number) {
  return netWeightMg > 0 ? Math.round((amountPaise * 1000) / netWeightMg) : 0;
}
