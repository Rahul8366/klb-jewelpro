import { query } from "./_generated/server";
import { v } from "convex/values";
import { requireAuthContext } from "./lib/auth";
import { boxStockByProduct, listBoxBalances } from "./lib/boxStock";

/**
 * One aggregated query for the whole dashboard — avoids a separate useQuery
 * per card. "Today" follows the shop's Asia/Kolkata calendar day.
 */
export const getSummary = query({
  args: {
    timeframe: v.optional(
      v.union(
        v.literal("week"),
        v.literal("month"),
        v.literal("quarter"),
        v.literal("half_year"),
        v.literal("year"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    const orgId = auth.organizationId;
    const timeframe = args.timeframe ?? "week";

    const todayStart = Math.floor((Date.now() + 19_800_000) / 86_400_000) * 86_400_000 - 19_800_000;
    const dayMs = 24 * 60 * 60 * 1000;

    let daysCount = 7;
    let timeframeLabel = "last 7 days";
    if (timeframe === "week") {
      daysCount = 7;
      timeframeLabel = "last 7 days";
    } else if (timeframe === "month") {
      daysCount = 30;
      timeframeLabel = "this month";
    } else if (timeframe === "quarter") {
      daysCount = 90;
      timeframeLabel = "this quarter";
    } else if (timeframe === "half_year") {
      daysCount = 180;
      timeframeLabel = "this half-year";
    } else if (timeframe === "year") {
      daysCount = 365;
      timeframeLabel = "this year";
    }

    const windowStart = todayStart - (daysCount - 1) * dayMs;
    const windowEnd = todayStart + dayMs;

    const [
      recentSales,
      recentPurchases,
      customers,
      suppliers,
      boxes,
      products,
      payments,
    ] = await Promise.all([
      ctx.db
        .query("sales")
        .withIndex("by_org_and_time", (q) => q.eq("organizationId", orgId).gte("createdAt", windowStart).lt("createdAt", windowEnd))
        .order("desc")
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect(),
      ctx.db
        .query("purchases")
        .withIndex("by_org_and_time", (q) => q.eq("organizationId", orgId).gte("createdAt", windowStart).lt("createdAt", windowEnd))
        .order("desc")
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect(),
      ctx.db
        .query("customers")
        .withIndex("by_org", (q) => q.eq("organizationId", orgId))
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect(),
      ctx.db
        .query("suppliers")
        .withIndex("by_org", (q) => q.eq("organizationId", orgId))
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect(),
      listBoxBalances(ctx, orgId),
      ctx.db
        .query("products")
        .withIndex("by_org", (q) => q.eq("organizationId", orgId))
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect(),
      ctx.db
        .query("payments")
        .withIndex("by_org_and_time", (q) => q.eq("organizationId", orgId).gte("createdAt", windowStart).lt("createdAt", windowEnd))
        .order("desc")
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect(),
    ]);

    const todaysSalesPaise = recentSales
      .filter((s) => s.createdAt >= todayStart && s.status === "finalized" && s.documentType === "sales_invoice")
      .reduce((sum, s) => sum + s.totalPaise, 0);
    const todaysPurchasesPaise = recentPurchases
      .filter((p) => p.createdAt >= todayStart && p.status === "finalized" && (!p.documentType || p.documentType === "purchase_invoice"))
      .reduce((sum, p) => sum + p.totalPaise, 0);

    const timeframeSalesPaise = recentSales
      .filter((s) => s.createdAt >= windowStart && s.status === "finalized" && s.documentType === "sales_invoice")
      .reduce((sum, s) => sum + s.totalPaise, 0);

    // Net cash position derived from recorded payments — not a full
    // accounting ledger (that's Stage 2 Accounting Engine, out of Phase 1
    // scope). Old gold exchange is a trade-in, not cash, so it's excluded.
    const netCashPaise = payments.reduce((sum, p) => {
      if (p.mode === "old_gold_exchange") return sum;
      const signed = p.direction === "receipt" ? p.amountPaise : -p.amountPaise;
      return sum + signed;
    }, 0);

    // Calendar days or intervals (oldest first) — drives the dashboard sparklines
    // and the Sales Overview chart.
    const pointCount = timeframe === "week" ? 7 : timeframe === "month" ? 15 : 12;
    const intervalMs = pointCount > 1 ? Math.floor(((daysCount - 1) * dayMs) / (pointCount - 1)) : dayMs;

    const trend = Array.from({ length: pointCount }, (_, i) => {
      const bucketStart = windowStart + i * intervalMs;
      const bucketEnd = i === pointCount - 1 ? windowEnd : bucketStart + intervalMs;
      const salesPaise = recentSales
        .filter((s) => s.createdAt >= bucketStart && s.createdAt < bucketEnd && s.status === "finalized" && s.documentType === "sales_invoice")
        .reduce((sum, s) => sum + s.totalPaise, 0);
      const purchasesPaise = recentPurchases
        .filter((p) => p.createdAt >= bucketStart && p.createdAt < bucketEnd && p.status === "finalized" && (!p.documentType || p.documentType === "purchase_invoice"))
        .reduce((sum, p) => sum + p.totalPaise, 0);
      const cashPaise = payments
        .filter((p) => p.createdAt >= bucketStart && p.createdAt < bucketEnd && p.mode !== "old_gold_exchange")
        .reduce((sum, p) => sum + (p.direction === "receipt" ? p.amountPaise : -p.amountPaise), 0);
      return { date: bucketStart, salesPaise, purchasesPaise, cashPaise };
    });

    function deltaPercent(today: number, yesterday: number): number | null {
      if (yesterday === 0) return today === 0 ? 0 : null;
      return Math.round(((today - yesterday) / Math.abs(yesterday)) * 100);
    }
    const yesterday = trend.length >= 2 ? trend[trend.length - 2] : trend[0];
    const salesDeltaPercent = yesterday ? deltaPercent(todaysSalesPaise, yesterday.salesPaise) : 0;
    const purchasesDeltaPercent = yesterday ? deltaPercent(todaysPurchasesPaise, yesterday.purchasesPaise) : 0;
    const netCashDeltaPercent = yesterday ? deltaPercent(netCashPaise, yesterday.cashPaise) : 0;

    const totalReceivablesPaise = customers.reduce((sum, c) => {
      const balance = c.currentBalancePaise ?? c.openingBalancePaise;
      return sum + Math.max(0, balance);
    }, 0);
    const totalPayablesPaise = suppliers.reduce((sum, s) => {
      const balance = s.currentBalancePaise ?? s.openingBalancePaise;
      return sum + Math.max(0, balance);
    }, 0);


    // Box stock is gross weight, split by the metal each box holds.
    const metalTotals = { gold: 0, silver: 0, unset: 0 };
    let totalPieces = 0;
    for (const { box, weightMg, pieces } of boxes) {
      if (!box.isActive) continue;
      metalTotals[box.metal ?? "unset"] += weightMg;
      totalPieces += pieces;
    }
    const goldStockMg = metalTotals.gold;
    const silverStockMg = metalTotals.silver;
    const stockByPurity = [
      { purityId: "gold", label: "Gold boxes", metal: "gold", netWeightMg: metalTotals.gold },
      { purityId: "silver", label: "Silver boxes", metal: "silver", netWeightMg: metalTotals.silver },
      ...(metalTotals.unset ? [{ purityId: "unset", label: "Boxes with no metal set", metal: "—", netWeightMg: metalTotals.unset }] : []),
    ];
    const stockMgByProduct = new Map([...(await boxStockByProduct(ctx, orgId))].map(([id, row]) => [id, row.weightMg]));

    // Today's receipts by payment mode — old gold/silver exchange is a trade-in, kept separate from cash/digital modes.
    const todaysPaymentsByMode: Record<string, number> = {};
    let todaysOldGoldExchangePaise = 0;
    for (const p of payments) {
      if (p.createdAt < todayStart || p.direction !== "receipt") continue;
      if (p.mode === "old_gold_exchange") {
        todaysOldGoldExchangePaise += p.amountPaise;
        continue;
      }
      todaysPaymentsByMode[p.mode] = (todaysPaymentsByMode[p.mode] ?? 0) + p.amountPaise;
    }

    const lowStockCount = products.filter((p) => {
      if (!p.reorderLevelMg || !p.isActive) return false;
      return (stockMgByProduct.get(p._id) ?? 0) < p.reorderLevelMg;
    }).length;

    const customerNameById = new Map(customers.map((c) => [c._id, c.name]));
    const recentInvoices = recentSales
      .filter((s) => s.status === "finalized" && s.documentType === "sales_invoice")
      .slice(0, 5)
      .map((s) => ({
        _id: s._id,
        invoiceNumber: s.invoiceNumber,
        customerName: customerNameById.get(s.customerId) ?? "—",
        totalPaise: s.totalPaise,
        createdAt: s.createdAt,
      }));

    return {
      todaysSalesPaise,
      todaysPurchasesPaise,
      timeframeSalesPaise,
      timeframeLabel,
      netCashPaise,
      totalReceivablesPaise,
      totalPayablesPaise,
      goldStockMg,
      silverStockMg,
      stockByPurity,
      totalOrnamentCount: totalPieces,
      lowStockCount,
      recentInvoices,
      todaysPaymentsByMode,
      todaysOldGoldExchangePaise,
      trend,
      salesDeltaPercent,
      purchasesDeltaPercent,
      netCashDeltaPercent,
    };
  },
});

const IST_OFFSET_MS = 19_800_000;

/** Start of today / this week (Monday) / this month / this year, India time, as UTC milliseconds. */
function istPeriodStarts(now: number) {
  const ist = new Date(now + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const d = ist.getUTCDate();
  const dayMs = 86_400_000;
  const today = Date.UTC(y, m, d) - IST_OFFSET_MS;
  const daysSinceMonday = (ist.getUTCDay() + 6) % 7;
  return {
    today,
    week: today - daysSinceMonday * dayMs,
    month: Date.UTC(y, m, 1) - IST_OFFSET_MS,
    year: Date.UTC(y, 0, 1) - IST_OFFSET_MS,
  };
}

/**
 * Dashboard "Sold" tiles: sales bills for today, this week (from Monday), this
 * month and this calendar year — amount and bill count for each, plus gold and
 * silver net weight sold for today, the week and the month.
 */
export const getSoldPeriods = query({
  args: {},
  handler: async (ctx) => {
    const auth = await requireAuthContext(ctx);
    const orgId = auth.organizationId;
    const starts = istPeriodStarts(Date.now());
    const sales = (
      await ctx.db
        .query("sales")
        .withIndex("by_org_and_time", (q) => q.eq("organizationId", orgId).gte("createdAt", starts.year))
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
        .collect()
    ).filter((s) => s.status === "finalized" && s.documentType === "sales_invoice");

    // Net weight by metal, only for this month's and this week's bills (the year would read too many item rows).
    const weightsFrom = Math.min(starts.month, starts.week);
    const weightBySale = new Map<string, { gold: number; silver: number }>();
    for (const sale of sales) {
      if (sale.createdAt < weightsFrom) continue;
      // Skip lines an edit replaced (soft-deleted), or every edit would add the weight again.
      const items = await ctx.db.query("saleItems").withIndex("by_sale", (q) => q.eq("saleId", sale._id)).filter((q) => q.eq(q.field("deletedAt"), undefined)).collect();
      const w = { gold: 0, silver: 0 };
      for (const item of items) if (item.metal) w[item.metal] += item.netWeightMg;
      weightBySale.set(sale._id, w);
    }

    function period(from: number, withWeights: boolean) {
      const inPeriod = sales.filter((s) => s.createdAt >= from);
      const result = { amountPaise: 0, bills: inPeriod.length, goldNetMg: null as number | null, silverNetMg: null as number | null };
      for (const s of inPeriod) result.amountPaise += s.totalPaise;
      if (withWeights) {
        result.goldNetMg = 0;
        result.silverNetMg = 0;
        for (const s of inPeriod) {
          const w = weightBySale.get(s._id);
          if (w) {
            result.goldNetMg += w.gold;
            result.silverNetMg += w.silver;
          }
        }
      }
      return result;
    }

    return {
      today: period(starts.today, true),
      week: period(starts.week, true),
      month: period(starts.month, true),
      year: period(starts.year, false),
      yearLabel: String(new Date(Date.now() + IST_OFFSET_MS).getUTCFullYear()),
    };
  },
});

type PurityRow = {
  key: string;
  purityId: string | null;
  label: string;
  metal: "gold" | "silver" | null;
  purityBasisPoints: number | null;
  stockGrossMg: number;
  stockNetMg: number;
  stockPieces: number;
  soldGrossMg: number;
  soldNetMg: number;
  soldPieces: number;
  soldAmountPaise: number;
  soldBills: number;
};

/**
 * Home → Purity-wise overview of gold and silver: for each purity (24K, 22K,
 * Silver 925…) the stock in hand (boxes, plus loose GST item stock) and what
 * was sold in the chosen period. Stock with no purity set shows as "Purity not
 * set" for its metal. Fine weight = net weight × purity.
 */
export const purityOverview = query({
  args: { period: v.union(v.literal("today"), v.literal("week"), v.literal("month"), v.literal("year")) },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "home", action: "view" });
    const orgId = auth.organizationId;
    const from = istPeriodStarts(Date.now())[args.period];

    const [purities, products, entries, looseStock, boxes, sales] = await Promise.all([
      ctx.db.query("metalPurities").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect(),
      ctx.db.query("products").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect(),
      ctx.db.query("boxEntries").withIndex("by_org", (q) => q.eq("organizationId", orgId)).filter((q) => q.eq(q.field("deletedAt"), undefined)).collect(),
      ctx.db.query("productStock").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect(),
      listBoxBalances(ctx, orgId),
      ctx.db.query("sales").withIndex("by_org_and_time", (q) => q.eq("organizationId", orgId).gte("createdAt", from))
        .filter((q) => q.eq(q.field("deletedAt"), undefined)).collect(),
    ]);
    const purityById = new Map(purities.map((p) => [String(p._id), p]));
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const rows = new Map<string, PurityRow>();
    const row = (purityId: string | undefined, metal: "gold" | "silver" | undefined) => {
      const purity = purityId ? purityById.get(purityId) : undefined;
      const rowMetal = purity?.metal ?? metal ?? null;
      const key = purity ? String(purity._id) : `unset-${rowMetal ?? "none"}`;
      let r = rows.get(key);
      if (!r) {
        r = {
          key, purityId: purity ? String(purity._id) : null,
          label: purity?.label ?? "Purity not set", metal: rowMetal, purityBasisPoints: purity?.purityBasisPoints ?? null,
          stockGrossMg: 0, stockNetMg: 0, stockPieces: 0, soldGrossMg: 0, soldNetMg: 0, soldPieces: 0, soldAmountPaise: 0, soldBills: 0,
        };
        rows.set(key, r);
      }
      return r;
    };

    // Stock in boxes: each item row has its own purity; stock not assigned to an item has none.
    const activeBoxes = new Map(boxes.filter(({ box }) => box.isActive).map((b) => [String(b.box._id), b]));
    const assigned = new Map<string, { weightMg: number; pieces: number }>();
    for (const entry of entries) {
      const box = activeBoxes.get(String(entry.boxId));
      if (!box) continue;
      const product = productById.get(String(entry.productId));
      const r = row(entry.metalPurityId ? String(entry.metalPurityId) : product?.metalPurityId ? String(product.metalPurityId) : undefined, box.box.metal);
      r.stockGrossMg += entry.weightMg;
      r.stockNetMg += entry.netWeightMg;
      r.stockPieces += entry.pieces;
      const a = assigned.get(String(entry.boxId)) ?? { weightMg: 0, pieces: 0 };
      a.weightMg += entry.weightMg;
      a.pieces += entry.pieces;
      assigned.set(String(entry.boxId), a);
    }
    for (const [boxId, { box, weightMg, pieces }] of activeBoxes) {
      const a = assigned.get(boxId) ?? { weightMg: 0, pieces: 0 };
      const freeWeight = weightMg - a.weightMg;
      const freePieces = pieces - a.pieces;
      if (freeWeight <= 0 && freePieces <= 0) continue;
      const r = row(undefined, box.metal);
      r.stockGrossMg += Math.max(0, freeWeight);
      r.stockNetMg += Math.max(0, freeWeight);
      r.stockPieces += Math.max(0, freePieces);
    }
    // GST companies: loose item stock not in a box, at the item's purity.
    for (const stock of looseStock) {
      if (stock.weightMg <= 0 && stock.pieces <= 0) continue;
      const product = productById.get(String(stock.productId));
      const r = row(product?.metalPurityId ? String(product.metalPurityId) : undefined, undefined);
      r.stockGrossMg += Math.max(0, stock.weightMg);
      r.stockNetMg += Math.max(0, product?.netWeightMg !== undefined && product.grossWeightMg ? Math.round((stock.weightMg * product.netWeightMg) / product.grossWeightMg) : stock.weightMg);
      r.stockPieces += Math.max(0, stock.pieces);
    }

    // Sold in the period: finalized sales bills, lines an edit replaced left out.
    for (const sale of sales) {
      if (sale.status !== "finalized" || sale.documentType !== "sales_invoice") continue;
      const items = await ctx.db.query("saleItems").withIndex("by_sale", (q) => q.eq("saleId", sale._id)).filter((q) => q.eq(q.field("deletedAt"), undefined)).collect();
      const inBill = new Set<string>();
      for (const item of items) {
        const product = productById.get(String(item.productId));
        const r = row(item.metalPurityId ? String(item.metalPurityId) : product?.metalPurityId ? String(product.metalPurityId) : undefined, item.metal);
        r.soldGrossMg += item.grossWeightMg;
        r.soldNetMg += item.netWeightMg;
        r.soldPieces += item.pieces ?? (item.boxItemId ? 1 : 0);
        r.soldAmountPaise += item.lineTotalPaise;
        if (!inBill.has(r.key)) {
          r.soldBills += 1;
          inBill.add(r.key);
        }
      }
    }

    const metalOrder = (m: string | null) => (m === "gold" ? 0 : m === "silver" ? 1 : 2);
    return [...rows.values()]
      .filter((r) => r.stockGrossMg || r.stockPieces || r.soldNetMg || r.soldAmountPaise || r.purityId)
      .sort((a, b) => metalOrder(a.metal) - metalOrder(b.metal) || (b.purityBasisPoints ?? -1) - (a.purityBasisPoints ?? -1) || a.label.localeCompare(b.label));
  },
});
