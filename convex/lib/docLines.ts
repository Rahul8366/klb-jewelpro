import { v } from "convex/values";
import { basisPointsOf, makingChargeFor, metalValuePaise, netWeightMg as netOf } from "../../src/lib/jewelry-calc";

/**
 * The New Sale bill's line and bill options, shared by the other documents
 * (sale order, delivery challan, quotation, purchase order, returns without
 * an invoice): Category (metal), Description, Qty, Price / pc, making as
 * ₹ / ₹ per g / %, line discount, and on the bill a discount and an old-item
 * deduction. Every field is optional so older callers and rows still work.
 */
export const docLineExtras = {
  /** Description printed on the document (defaults to the item name). */
  description: v.optional(v.string()),
  metal: v.optional(v.union(v.literal("gold"), v.literal("silver"))),
  pieces: v.optional(v.number()),
  /** Fixed price per piece: the line is Qty × price instead of net weight × rate. */
  unitPricePaise: v.optional(v.number()),
  makingChargeMode: v.optional(v.union(v.literal("fixed"), v.literal("per_gram"), v.literal("percent"))),
  /** Paise, paise per gram, or basis points, per makingChargeMode. */
  makingChargeValue: v.optional(v.number()),
  lineDiscountPaise: v.optional(v.number()),
};

export const docBillExtras = {
  oldItemDeductionPaise: v.optional(v.number()),
  oldItemDeductionNote: v.optional(v.string()),
};

export const discountArgs = {
  discountMode: v.optional(v.union(v.literal("percent"), v.literal("fixed"), v.literal("none"))),
  /** Basis points for percent, paise for fixed. */
  discountValue: v.optional(v.number()),
};

type DocLineInput = {
  grossWeightMg: number;
  stoneWeightMg: number;
  ratePerGramPaise: number;
  makingChargePaise: number;
  pieces?: number;
  unitPricePaise?: number;
  makingChargeMode?: "fixed" | "per_gram" | "percent";
  makingChargeValue?: number;
  lineDiscountPaise?: number;
};

const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * Checks a document line and works out its pieces, price per piece and
 * making charge. A line with a price per piece needs no weight or rate.
 */
export function checkDocLine(item: DocLineInput, label: string) {
  const unitPricePaise = item.unitPricePaise ?? 0;
  const pieces = item.pieces ?? 1;
  if (!safe(unitPricePaise)) throw new Error(`Price per piece for "${label}" must be zero or more.`);
  if (!safe(pieces)) throw new Error(`Qty for "${label}" must be a whole number.`);
  const byPiece = unitPricePaise > 0;
  if (byPiece && pieces < 1) throw new Error(`Enter the Qty for "${label}".`);
  if (!safe(item.grossWeightMg) || (item.grossWeightMg === 0 && !byPiece)) throw new Error(`Enter the gross weight for "${label}" (or a price per piece).`);
  if (!safe(item.stoneWeightMg) || item.stoneWeightMg > item.grossWeightMg) throw new Error(`Net weight of "${label}" cannot be more than its gross weight.`);
  if (!safe(item.ratePerGramPaise) || (item.ratePerGramPaise === 0 && !byPiece)) throw new Error(`Enter the rate per gram for "${label}" (or a price per piece).`);
  if (item.lineDiscountPaise !== undefined && !safe(item.lineDiscountPaise)) throw new Error(`Discount for "${label}" must be zero or more.`);
  let makingChargePaise = item.makingChargePaise;
  if (item.makingChargeMode) {
    const value = item.makingChargeValue ?? 0;
    if (!safe(value) || (item.makingChargeMode === "percent" && value > 10000)) throw new Error(`Making charge for "${label}" must be a valid amount${item.makingChargeMode === "percent" ? " between 0 and 100%" : ""}.`);
    const net = netOf(item.grossWeightMg, item.stoneWeightMg);
    const metalValue = byPiece ? unitPricePaise * pieces : metalValuePaise(net, item.ratePerGramPaise);
    makingChargePaise = makingChargeFor(item.makingChargeMode, value, net, metalValue);
  }
  if (!safe(makingChargePaise)) throw new Error(`Making charge for "${label}" must be zero or more.`);
  return { pieces, unitPricePaise: byPiece ? unitPricePaise : undefined, makingChargePaise };
}

/** Bill discount (on the subtotal) and old-item deduction, checked. */
export function billAdjustments(
  subtotalPaise: number,
  args: { discountMode?: "percent" | "fixed" | "none"; discountValue?: number; oldItemDeductionPaise?: number; oldItemDeductionNote?: string },
) {
  const value = args.discountValue ?? 0;
  if (!safe(value) || (args.discountMode === "percent" && value > 10000)) throw new Error("Discount must be a valid amount (0 to 100% for a percentage).");
  let discountPaise = args.discountMode === "percent" ? basisPointsOf(subtotalPaise, value) : args.discountMode === "fixed" ? value : 0;
  discountPaise = Math.min(discountPaise, Math.max(0, subtotalPaise));
  const oldItemDeductionPaise = args.oldItemDeductionPaise ?? 0;
  if (!safe(oldItemDeductionPaise)) throw new Error("Old item deduction must be zero or more.");
  const oldItemDeductionNote = args.oldItemDeductionNote?.trim().slice(0, 120) || undefined;
  return { discountPaise, oldItemDeductionPaise, oldItemDeductionNote };
}

/** A line on a return without an invoice: weights, box, and either an amount or the bill's pricing fields. */
export const returnLineValidator = v.object({
  ...docLineExtras,
  productId: v.optional(v.id("products")),
  label: v.optional(v.string()),
  metalPurityId: v.optional(v.id("metalPurities")),
  grossWeightMg: v.number(),
  netWeightMg: v.number(),
  pieces: v.number(),
  /** The line's value when it is not priced from rate / price per piece below. */
  amountPaise: v.number(),
  boxId: v.optional(v.id("boxes")),
  ratePerGramPaise: v.optional(v.number()),
});

type ReturnLine = typeof returnLineValidator.type;

/**
 * Checks a return line and works out its value: Qty × price per piece or net
 * weight × rate, plus making, less the line discount. A line with neither
 * keeps the amount typed in. Returns carry no GST.
 */
export function priceReturnLine(item: ReturnLine, label: string) {
  const byPiece = (item.unitPricePaise ?? 0) > 0;
  if (!Number.isSafeInteger(item.pieces) || item.pieces < 0) throw new Error(`Pieces for "${label}" must be 0 or more.`);
  if (!safe(item.grossWeightMg) || (item.grossWeightMg === 0 && !byPiece)) throw new Error(`Enter the gross weight for "${label}" (or a price per piece).`);
  if (!safe(item.netWeightMg) || item.netWeightMg > item.grossWeightMg || (item.netWeightMg === 0 && item.grossWeightMg > 0)) {
    throw new Error(`Net weight of "${label}" must be more than zero and not more than its gross weight.`);
  }
  if (!safe(item.amountPaise)) throw new Error(`Amount for "${label}" must be zero or more.`);
  const priced = byPiece || (item.ratePerGramPaise ?? 0) > 0;
  if (!priced) return { amountPaise: item.amountPaise, makingChargePaise: 0, unitPricePaise: undefined, ratePerGramPaise: undefined };
  const line = checkDocLine(
    { grossWeightMg: item.grossWeightMg, stoneWeightMg: item.grossWeightMg - item.netWeightMg, ratePerGramPaise: item.ratePerGramPaise ?? 0, makingChargePaise: 0, pieces: Math.max(item.pieces, byPiece ? 1 : 0), unitPricePaise: item.unitPricePaise, makingChargeMode: item.makingChargeMode, makingChargeValue: item.makingChargeValue, lineDiscountPaise: item.lineDiscountPaise },
    label,
  );
  const metalValue = line.unitPricePaise ? line.unitPricePaise * line.pieces : metalValuePaise(item.netWeightMg, item.ratePerGramPaise ?? 0);
  const amountPaise = Math.max(0, metalValue + line.makingChargePaise - (item.lineDiscountPaise ?? 0));
  return { amountPaise, makingChargePaise: line.makingChargePaise, unitPricePaise: line.unitPricePaise, ratePerGramPaise: item.ratePerGramPaise };
}
