import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAuthContext } from "./lib/auth";
import { movementKind, stockHistory, stockQty, stockValuePaise, UNIT_LABEL, ZERO } from "./lib/stockHistory";
import { isInterState } from "../src/lib/gst-rate";
import {
  isPurchaseInvoice, isPurchaseReturn, isSaleInvoice, isSaleReturn, live, partyNames, purchasesInRange, salesInRange,
} from "./partyReports";

/**
 * The rest of Vyapar's report list: stock-based Item / Category Profit & Loss,
 * Stock Detail, Item Detail, Item Report By Party, Item Wise Discount, the
 * Purchase bill list, Sale / Purchase Orders, GST Rate Report and Loan
 * Statement. Read-only, built from the existing tables.
 */

const range = { startDate: v.number(), endDate: v.number() };

/** Each sale line's amount after its share of the bill discount, tax included, and its tax. */
function saleLineAmounts(sale: Doc<"sales">, lines: Doc<"saleItems">[]) {
  const preTax = lines.reduce((a, l) => a + l.lineTotalPaise - l.lineTaxPaise, 0);
  const value = sale.subtotalPaise - sale.discountPaise;
  return lines.map((l) => {
    const base = l.lineTotalPaise - l.lineTaxPaise;
    const discounted = preTax > 0 ? Math.round((value * base) / preTax) : 0;
    return { line: l, amountPaise: discounted + l.lineTaxPaise, taxPaise: l.lineTaxPaise, discountPaise: base - discounted + (l.lineDiscountPaise ?? 0) };
  });
}

/** Each purchase line's amount with its share of the bill discount and tax, and that tax. */
function purchaseLineAmounts(p: Doc<"purchases">, lines: Doc<"purchaseItems">[]) {
  const sum = lines.reduce((a, l) => a + l.lineTotalPaise, 0);
  return lines.map((l) => {
    const share = (n: number) => (sum > 0 ? Math.round((n * l.lineTotalPaise) / sum) : 0);
    const tax = share(p.taxPaise);
    return { line: l, amountPaise: l.lineTotalPaise - share(p.discountPaise ?? 0) + tax, taxPaise: tax };
  });
}

function groupBy<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

const lineQty = (p: Doc<"products"> | undefined, l: { netWeightMg: number; grossWeightMg: number; pieces?: number }) =>
  p ? stockQty(p, { weightMg: l.grossWeightMg, pieces: l.pieces ?? 1 }) : (l.pieces ?? 1);

// ---------------------------------------------------------------------------
// Item / category profit & loss (Vyapar's stock-based method)
// ---------------------------------------------------------------------------

/**
 * Per item, Vyapar's columns: Sale, Credit Note / Sale Return, Purchase,
 * Debit Note / Purchase Return, Opening Stock, Closing Stock (at purchase
 * price), Tax Receivable, Tax Payable, and
 * Net = Sale − Cr. Note − Purchase + Dr. Note − Opening + Closing + Tax Receivable − Tax Payable.
 * Sale and purchase amounts include GST (after bill discount); the tax columns take it back out.
 */
export const itemProfitLoss = query({
  args: range,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [sales, purchases, products, categories, saleItems, purchaseItems, history] = await Promise.all([
      salesInRange(ctx, org, args.startDate, args.endDate),
      purchasesInRange(ctx, org, args.startDate, args.endDate),
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("stockCategories").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("saleItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("purchaseItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      stockHistory(ctx, org),
    ]);
    const categoryName = new Map(categories.map((c) => [String(c._id), c.name]));
    type Row = {
      id: string; name: string; category: string; salePaise: number; saleReturnPaise: number; purchasePaise: number; purchaseReturnPaise: number;
      openingPaise: number; closingPaise: number; taxReceivablePaise: number; taxPayablePaise: number; netPaise: number;
    };
    const rows = new Map<string, Row>();
    const opening = history.stockAt(args.startDate - 1);
    const closing = history.stockAt(args.endDate);
    for (const p of products) {
      const k = String(p._id);
      rows.set(k, {
        id: k, name: p.name, category: p.stockCategoryId ? (categoryName.get(String(p.stockCategoryId)) ?? "—") : "Uncategorised",
        salePaise: 0, saleReturnPaise: 0, purchasePaise: 0, purchaseReturnPaise: 0,
        openingPaise: stockValuePaise(p, opening.get(k) ?? ZERO), closingPaise: stockValuePaise(p, closing.get(k) ?? ZERO),
        taxReceivablePaise: 0, taxPayablePaise: 0, netPaise: 0,
      });
    }

    const saleById = new Map(sales.filter((s) => isSaleInvoice(s) || isSaleReturn(s)).map((s) => [String(s._id), s]));
    for (const [saleId, lines] of groupBy(live(saleItems).filter((l) => saleById.has(String(l.saleId))), (l) => String(l.saleId))) {
      const sale = saleById.get(saleId)!;
      for (const { line, amountPaise, taxPaise } of saleLineAmounts(sale, lines)) {
        const r = rows.get(String(line.productId));
        if (!r) continue;
        if (isSaleReturn(sale)) {
          r.saleReturnPaise += amountPaise;
          r.taxPayablePaise -= taxPaise;
        } else {
          r.salePaise += amountPaise;
          r.taxPayablePaise += taxPaise;
        }
      }
    }
    const purchaseById = new Map(purchases.filter((p) => isPurchaseInvoice(p) || isPurchaseReturn(p)).map((p) => [String(p._id), p]));
    for (const [purchaseId, lines] of groupBy(live(purchaseItems).filter((l) => purchaseById.has(String(l.purchaseId))), (l) => String(l.purchaseId))) {
      const purchase = purchaseById.get(purchaseId)!;
      for (const { line, amountPaise, taxPaise } of purchaseLineAmounts(purchase, lines)) {
        const r = rows.get(String(line.productId));
        if (!r) continue;
        if (isPurchaseReturn(purchase)) {
          r.purchaseReturnPaise += amountPaise;
          r.taxReceivablePaise -= taxPaise;
        } else {
          r.purchasePaise += amountPaise;
          r.taxReceivablePaise += taxPaise;
        }
      }
    }
    const out = [...rows.values()];
    for (const r of out) {
      r.netPaise = r.salePaise - r.saleReturnPaise - r.purchasePaise + r.purchaseReturnPaise - r.openingPaise + r.closingPaise + r.taxReceivablePaise - r.taxPayablePaise;
    }
    // Items deleted earlier with nothing in the period are left out.
    const deleted = new Set(products.filter((p) => p.deletedAt).map((p) => String(p._id)));
    return out
      .filter((r) => !deleted.has(r.id) || r.salePaise || r.saleReturnPaise || r.purchasePaise || r.purchaseReturnPaise || r.openingPaise || r.closingPaise)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ---------------------------------------------------------------------------
// Stock Detail / Item Detail
// ---------------------------------------------------------------------------

/** Per item for the period: opening qty, purchased, sold, adjusted and closing qty, with purchase and sale amounts. */
export const stockDetail = query({
  args: range,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [products, categories, history, sales, purchases, saleItems, purchaseItems] = await Promise.all([
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("stockCategories").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      stockHistory(ctx, org),
      salesInRange(ctx, org, args.startDate, args.endDate),
      purchasesInRange(ctx, org, args.startDate, args.endDate),
      ctx.db.query("saleItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("purchaseItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
    ]);
    const categoryName = new Map(categories.map((c) => [String(c._id), c.name]));
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const opening = history.stockAt(args.startDate - 1);
    const closing = history.stockAt(args.endDate);

    type Row = { id: string; name: string; category: string; unit: string; openingQty: number; purchaseQty: number; purchasePaise: number; saleQty: number; salePaise: number; adjustmentQty: number; closingQty: number };
    const rows = new Map<string, Row>();
    for (const p of products) {
      if (p.deletedAt || p.itemType === "service") continue;
      const k = String(p._id);
      rows.set(k, {
        id: k, name: p.name, category: p.stockCategoryId ? (categoryName.get(String(p.stockCategoryId)) ?? "—") : "Uncategorised",
        unit: UNIT_LABEL[p.unit], openingQty: stockQty(p, opening.get(k) ?? ZERO), purchaseQty: 0, purchasePaise: 0, saleQty: 0, salePaise: 0,
        adjustmentQty: 0, closingQty: stockQty(p, closing.get(k) ?? ZERO),
      });
    }
    for (const m of history.movements) {
      if (m.createdAt < args.startDate || m.createdAt > args.endDate) continue;
      const r = rows.get(String(m.productId));
      const p = productById.get(String(m.productId));
      if (!r || !p) continue;
      const qty = stockQty(p, { weightMg: m.netWeightMg, pieces: m.quantity }) * (m.direction === "in" ? 1 : -1);
      const kind = movementKind(m.sourceTable);
      if (kind === "sale") r.saleQty -= qty;
      else if (kind === "purchase") r.purchaseQty += qty;
    }
    for (const r of rows.values()) r.adjustmentQty = r.closingQty - r.openingQty - r.purchaseQty + r.saleQty;

    const saleById = new Map(sales.filter((s) => isSaleInvoice(s) || isSaleReturn(s)).map((s) => [String(s._id), s]));
    for (const l of live(saleItems)) {
      const s = saleById.get(String(l.saleId));
      const r = s && rows.get(String(l.productId));
      if (r) r.salePaise += (isSaleReturn(s) ? -1 : 1) * l.lineTotalPaise;
    }
    const purchaseById = new Map(purchases.filter((p) => isPurchaseInvoice(p) || isPurchaseReturn(p)).map((p) => [String(p._id), p]));
    for (const l of live(purchaseItems)) {
      const p = purchaseById.get(String(l.purchaseId));
      const r = p && rows.get(String(l.productId));
      if (r) r.purchasePaise += (isPurchaseReturn(p) ? -1 : 1) * l.lineTotalPaise;
    }
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return [...rows.values()]
      .map((r) => ({ ...r, openingQty: round(r.openingQty), purchaseQty: round(r.purchaseQty), saleQty: round(r.saleQty), adjustmentQty: round(r.adjustmentQty), closingQty: round(r.closingQty) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** One item, day by day: quantity sold, purchased and adjusted, and the closing stock each day. */
export const itemDetail = query({
  args: { ...range, productId: v.id("products") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const product = await ctx.db.get(args.productId);
    if (!product || product.organizationId !== auth.organizationId) return null;
    const history = await stockHistory(ctx, auth.organizationId);
    const openingQty = stockQty(product, history.stockAt(args.startDate - 1).get(String(product._id)) ?? ZERO);
    const days = new Map<number, { date: number; saleQty: number; purchaseQty: number; adjustmentQty: number }>();
    for (const m of history.movements) {
      if (m.productId !== args.productId || m.createdAt < args.startDate || m.createdAt > args.endDate) continue;
      const d = new Date(m.createdAt);
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const row = days.get(day) ?? { date: day, saleQty: 0, purchaseQty: 0, adjustmentQty: 0 };
      const qty = stockQty(product, { weightMg: m.netWeightMg, pieces: m.quantity }) * (m.direction === "in" ? 1 : -1);
      const kind = movementKind(m.sourceTable);
      if (kind === "sale") row.saleQty -= qty;
      else if (kind === "purchase") row.purchaseQty += qty;
      else row.adjustmentQty += qty;
      days.set(day, row);
    }
    const round = (n: number) => Math.round(n * 1000) / 1000;
    let running = openingQty;
    const rows = [...days.values()].sort((a, b) => a.date - b.date).map((r) => {
      running += r.purchaseQty - r.saleQty + r.adjustmentQty;
      return { date: r.date, saleQty: round(r.saleQty), purchaseQty: round(r.purchaseQty), adjustmentQty: round(r.adjustmentQty), closingQty: round(running) };
    });
    return { name: product.name, unit: UNIT_LABEL[product.unit], openingQty: round(openingQty), closingQty: round(running), rows };
  },
});

// ---------------------------------------------------------------------------
// Item Report By Party / Item Wise Discount
// ---------------------------------------------------------------------------

/** Per item: quantity and amount sold and bought (returns deducted), for every party or one party ("c:<id>" / "s:<id>"). */
export const itemReportByParty = query({
  args: { ...range, party: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [sales, purchases, products, saleItems, purchaseItems] = await Promise.all([
      salesInRange(ctx, org, args.startDate, args.endDate),
      purchasesInRange(ctx, org, args.startDate, args.endDate),
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("saleItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("purchaseItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
    ]);
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const wantSale = (s: Doc<"sales">) => !args.party || args.party === `c:${s.customerId}`;
    const wantPurchase = (p: Doc<"purchases">) => !args.party || args.party === `s:${p.supplierId}`;
    const saleById = new Map(sales.filter((s) => (isSaleInvoice(s) || isSaleReturn(s)) && wantSale(s)).map((s) => [String(s._id), s]));
    const purchaseById = new Map(purchases.filter((p) => (isPurchaseInvoice(p) || isPurchaseReturn(p)) && wantPurchase(p)).map((p) => [String(p._id), p]));

    type Row = { id: string; name: string; unit: string; saleQty: number; salePaise: number; purchaseQty: number; purchasePaise: number };
    const rows = new Map<string, Row>();
    const row = (productId: string) => {
      const p = productById.get(productId);
      const r = rows.get(productId) ?? { id: productId, name: p?.name ?? "—", unit: p ? UNIT_LABEL[p.unit] : "", saleQty: 0, salePaise: 0, purchaseQty: 0, purchasePaise: 0 };
      rows.set(productId, r);
      return r;
    };
    for (const l of live(saleItems)) {
      const s = saleById.get(String(l.saleId));
      if (!s) continue;
      const k = isSaleReturn(s) ? -1 : 1;
      const r = row(String(l.productId));
      r.saleQty += k * lineQty(productById.get(String(l.productId)), l);
      r.salePaise += k * l.lineTotalPaise;
    }
    for (const l of live(purchaseItems)) {
      const p = purchaseById.get(String(l.purchaseId));
      if (!p) continue;
      const k = isPurchaseReturn(p) ? -1 : 1;
      const r = row(String(l.productId));
      r.purchaseQty += k * lineQty(productById.get(String(l.productId)), l);
      r.purchasePaise += k * l.lineTotalPaise;
    }
    return [...rows.values()].map((r) => ({ ...r, saleQty: Math.round(r.saleQty * 1000) / 1000, purchaseQty: Math.round(r.purchaseQty * 1000) / 1000 })).sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Per item sold: sale amount, discount given (line discount + share of bill discount) and average discount %. */
export const itemWiseDiscount = query({
  args: range,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [sales, products, saleItems] = await Promise.all([
      salesInRange(ctx, org, args.startDate, args.endDate),
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("saleItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
    ]);
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const saleById = new Map(sales.filter(isSaleInvoice).map((s) => [String(s._id), s]));
    const rows = new Map<string, { id: string; name: string; unit: string; qty: number; salePaise: number; discountPaise: number }>();
    for (const [saleId, lines] of groupBy(live(saleItems).filter((l) => saleById.has(String(l.saleId))), (l) => String(l.saleId))) {
      for (const { line, amountPaise, discountPaise } of saleLineAmounts(saleById.get(saleId)!, lines)) {
        const k = String(line.productId);
        const p = productById.get(k);
        const r = rows.get(k) ?? { id: k, name: p?.name ?? "—", unit: p ? UNIT_LABEL[p.unit] : "", qty: 0, salePaise: 0, discountPaise: 0 };
        r.qty += lineQty(p, line);
        r.salePaise += amountPaise;
        r.discountPaise += discountPaise;
        rows.set(k, r);
      }
    }
    return [...rows.values()]
      .map((r) => ({
        ...r,
        qty: Math.round(r.qty * 1000) / 1000,
        // Discount as a share of the price before discount.
        avgDiscountPercent: r.salePaise + r.discountPaise > 0 ? Math.round((r.discountPaise * 10000) / (r.salePaise + r.discountPaise)) / 100 : 0,
      }))
      .sort((a, b) => b.discountPaise - a.discountPaise);
  },
});

// ---------------------------------------------------------------------------
// Purchase bills / orders
// ---------------------------------------------------------------------------

const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", cheque: "Cheque", bank_transfer: "Bank Transfer", old_gold_exchange: "Old Gold Exchange" };

async function paymentModesFor(ctx: Parameters<typeof partyNames>[0], org: Doc<"organizations">["_id"], sourceTable: "sales" | "purchases") {
  const payments = await ctx.db.query("payments").withIndex("by_org", (q) => q.eq("organizationId", org)).collect();
  const modes = new Map<string, Set<string>>();
  for (const p of payments) {
    if (p.deletedAt || p.sourceTable !== sourceTable || !p.sourceId) continue;
    const set = modes.get(p.sourceId) ?? new Set<string>();
    set.add(MODE_LABEL[p.mode] ?? p.mode);
    modes.set(p.sourceId, set);
  }
  return (id: string) => [...(modes.get(id) ?? [])].join(", ");
}

/** Purchase bills and purchase returns in the period, Vyapar's Purchase report list. */
export const purchaseBills = query({
  args: range,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [purchases, names, modeOf] = await Promise.all([
      purchasesInRange(ctx, org, args.startDate, args.endDate),
      partyNames(ctx, org),
      paymentModesFor(ctx, org, "purchases"),
    ]);
    return purchases
      .filter((p) => isPurchaseInvoice(p) || isPurchaseReturn(p))
      .map((p) => ({
        id: String(p._id), date: p.createdAt, invoiceNumber: p.invoiceNumber, supplierBillNumber: p.supplierBillNumber ?? "",
        partyName: names.supplierById.get(String(p.supplierId))?.name ?? "—",
        txnType: isPurchaseReturn(p) ? "Purchase Return" : "Purchase", paymentType: modeOf(String(p._id)),
        totalPaise: p.totalPaise, paidPaise: p.amountPaidPaise, balancePaise: Math.max(0, p.totalPaise - p.amountPaidPaise),
      }))
      .sort((a, b) => a.date - b.date);
  },
});

/** Sale orders and purchase orders in the period, with their items. */
export const orders = query({
  args: range,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [sales, purchases, names, products, saleItems, purchaseItems] = await Promise.all([
      salesInRange(ctx, org, args.startDate, args.endDate),
      purchasesInRange(ctx, org, args.startDate, args.endDate),
      partyNames(ctx, org),
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("saleItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
      ctx.db.query("purchaseItems").withIndex("by_org", (q) => q.eq("organizationId", org)).collect(),
    ]);
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const saleOrders = sales.filter((s) => s.documentType === "sales_order");
    const purchaseOrders = purchases.filter((p) => p.documentType === "purchase_order");
    const list = [
      ...saleOrders.map((s) => ({
        id: String(s._id), date: s.createdAt, orderNumber: s.invoiceNumber, partyName: names.customerById.get(String(s.customerId))?.name ?? "—",
        txnType: "Sale Order", totalPaise: s.totalPaise, advancePaise: s.amountPaidPaise, balancePaise: Math.max(0, s.totalPaise - s.amountPaidPaise),
      })),
      ...purchaseOrders.map((p) => ({
        id: String(p._id), date: p.createdAt, orderNumber: p.invoiceNumber, partyName: names.supplierById.get(String(p.supplierId))?.name ?? "—",
        txnType: "Purchase Order", totalPaise: p.totalPaise, advancePaise: p.amountPaidPaise, balancePaise: Math.max(0, p.totalPaise - p.amountPaidPaise),
      })),
    ].sort((a, b) => a.date - b.date);

    type ItemRow = { id: string; name: string; txnType: string; unit: string; qty: number; weightMg: number; amountPaise: number };
    const items = new Map<string, ItemRow>();
    const add = (txnType: string, productId: string, qty: number, weightMg: number, amountPaise: number) => {
      const p = productById.get(productId);
      const key = `${txnType}:${productId}`;
      const r = items.get(key) ?? { id: key, name: p?.name ?? "—", txnType, unit: p ? UNIT_LABEL[p.unit] : "", qty: 0, weightMg: 0, amountPaise: 0 };
      r.qty += qty;
      r.weightMg += weightMg;
      r.amountPaise += amountPaise;
      items.set(key, r);
    };
    const saleOrderIds = new Set(saleOrders.map((s) => String(s._id)));
    for (const l of live(saleItems)) if (saleOrderIds.has(String(l.saleId))) add("Sale Order", String(l.productId), l.pieces ?? 1, l.grossWeightMg, l.lineTotalPaise);
    const purchaseOrderIds = new Set(purchaseOrders.map((p) => String(p._id)));
    for (const l of live(purchaseItems)) if (purchaseOrderIds.has(String(l.purchaseId))) add("Purchase Order", String(l.productId), l.pieces ?? 1, l.grossWeightMg, l.lineTotalPaise);
    return { list, items: [...items.values()].sort((a, b) => a.txnType.localeCompare(b.txnType) || a.name.localeCompare(b.name)) };
  },
});

// ---------------------------------------------------------------------------
// GST Rate Report (purchase side; the sale side comes from sales.exportLines)
// ---------------------------------------------------------------------------

/**
 * Purchase GST per rate. Purchase bills keep one GST amount per bill, so the
 * rate is the bill's tax ÷ taxable value, rounded to the nearest 0.25 %.
 */
export const purchaseGstRates = query({
  args: range,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const org = auth.organizationId;
    const [purchases, names, company] = await Promise.all([
      purchasesInRange(ctx, org, args.startDate, args.endDate),
      partyNames(ctx, org),
      ctx.db.get(org),
    ]);
    const rows = new Map<number, { rateBasisPoints: number; bills: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; taxPaise: number }>();
    for (const p of purchases) {
      if (!isPurchaseInvoice(p) && !isPurchaseReturn(p)) continue;
      const k = isPurchaseReturn(p) ? -1 : 1;
      const taxable = p.subtotalPaise - (p.discountPaise ?? 0);
      const rate = taxable > 0 && p.taxPaise > 0 ? Math.round((p.taxPaise * 10000) / taxable / 25) * 25 : 0;
      const inter = isInterState(p.stateOfSupply || names.supplierById.get(String(p.supplierId))?.state, company?.state);
      const r = rows.get(rate) ?? { rateBasisPoints: rate, bills: 0, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0 };
      r.bills += 1;
      r.taxablePaise += k * taxable;
      r.taxPaise += k * p.taxPaise;
      if (inter) r.igstPaise += k * p.taxPaise;
      else {
        const half = Math.round(p.taxPaise / 2);
        r.cgstPaise += k * half;
        r.sgstPaise += k * (p.taxPaise - half);
      }
      rows.set(rate, r);
    }
    return [...rows.values()].sort((a, b) => a.rateBasisPoints - b.rateBasisPoints);
  },
});

// ---------------------------------------------------------------------------
// Loan Statement
// ---------------------------------------------------------------------------

/** Loans taken (Accounting → Loan), per lender: opening balance, every entry with running balance, closing. */
export const loanStatement = query({
  args: { ...range, lender: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const entries = live(await ctx.db.query("accountEntries").withIndex("by_org", (q) => q.eq("organizationId", auth.organizationId)).collect())
      .filter((e) => e.status === "recorded" && (e.kind === "loan_taken" || e.kind === "loan_repaid" || e.kind === "loan_interest"))
      .sort((a, b) => a.entryDate - b.entryDate || a.createdAt - b.createdAt);
    const balances = new Map<string, number>();
    for (const e of entries) {
      const delta = e.kind === "loan_taken" ? e.amountPaise : e.kind === "loan_repaid" ? -e.amountPaise : 0;
      balances.set(e.name, (balances.get(e.name) ?? 0) + delta);
    }
    const lenders = [...balances].map(([name, balancePaise]) => ({ name, balancePaise })).sort((a, b) => a.name.localeCompare(b.name));
    const lender = args.lender ?? lenders[0]?.name;
    let opening = 0;
    const rows = [];
    let running = 0;
    for (const e of entries) {
      if (e.name !== lender) continue;
      const delta = e.kind === "loan_taken" ? e.amountPaise : e.kind === "loan_repaid" ? -e.amountPaise : 0;
      if (e.entryDate < args.startDate) {
        opening += delta;
        running = opening;
        continue;
      }
      if (e.entryDate > args.endDate) break;
      running += delta;
      rows.push({
        id: String(e._id), date: e.entryDate,
        txnType: e.kind === "loan_taken" ? "Loan Received" : e.kind === "loan_repaid" ? "Loan Repaid (EMI)" : "Interest Paid",
        description: e.description ?? "",
        increasePaise: e.kind === "loan_taken" ? e.amountPaise : 0,
        decreasePaise: e.kind === "loan_repaid" ? e.amountPaise : 0,
        interestPaise: e.kind === "loan_interest" ? e.amountPaise : 0,
        balancePaise: running,
      });
    }
    return { lenders, lender: lender ?? null, openingPaise: opening, closingPaise: rows.length ? running : opening, rows };
  },
});
