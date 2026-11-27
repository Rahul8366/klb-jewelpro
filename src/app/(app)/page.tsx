"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import {
  Boxes,
  Receipt,
  ShoppingCart,
  MessageCircle,
  ArrowUpRight,
  ArrowDownRight,
  Landmark,
  DatabaseBackup,
  Plus,
  Printer,
  ChevronRight,
  FileText,
  Calendar,
  Layers,
  Sparkles,
  TrendingUp,
  AlertTriangle,
  Clock,
  ArrowRight,
  Coins,
  ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MetalRateTicker } from "@/components/metal-rate-ticker";
import { formatPaise } from "@/lib/money";
import { mgToGramsDisplay } from "@/lib/jewelry-calc";
import { DueRemindersCard } from "@/components/due-reminders";
import { PurityOverviewCard } from "@/components/purity-overview";
import { useAccessInfo } from "@/components/access-context";
import { AreaChart, Area, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BrandLogo } from "@/components/brand-logo";

export default function DashboardPage() {
  const [timeframe, setTimeframe] = useState<"week" | "month" | "quarter" | "half_year" | "year">("week");
  const summary = useQuery(api.dashboard.getSummary, { timeframe });
  const sold = useQuery(api.dashboard.getSoldPeriods);
  const rates = useQuery(api.metalRates.getCurrent);
  const boxes = useQuery(api.boxes.list);
  const access = useQuery(api.organizations.getMyAccess);
  const router = useRouter();
  const { isViewOnly } = useAccessInfo();

  const latest = summary?.recentInvoices[0]?._id;

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (!["F2", "F3", "F4"].includes(e.key)) return;
      e.preventDefault();
      if (isViewOnly && e.key !== "F4") return;
      if (e.key === "F2") router.push("/sales/new");
      else if (e.key === "F3") router.push("/purchases/new");
      else if (latest)
        router.push(`/sales/invoices/${latest}/print?autoShare=1`);
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [router, latest, isViewOnly]);

  const payment = (mode: string) =>
    summary ? formatPaise(summary.todaysPaymentsByMode[mode] ?? 0) : "—";

  const istHour = Number(
    new Intl.DateTimeFormat("en-IN", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }).format(new Date()),
  );
  const greeting = istHour < 12 ? "Good morning" : istHour < 17 ? "Good afternoon" : "Good evening";
  const firstName = access?.user?.name?.trim().split(/\s+/)[0];

  const totalReceivables = summary?.totalReceivablesPaise ?? 0;
  const totalPayables = summary?.totalPayablesPaise ?? 0;
  const totalSales = summary?.todaysSalesPaise ?? 0;
  const totalPurchases = summary?.todaysPurchasesPaise ?? 0;
  const homePrefs = useQuery(api.appPreferences.get);
  const uploadedLogoUrl = useQuery(api.organizations.getInvoiceLogoUrl);
  const lowStock = useQuery(api.stockReports.itemStock, {})?.filter((r) => r.isLow && r.isActive) ?? [];

  return (
    <div className="counter-dashboard mx-auto flex max-w-7xl flex-col gap-5 sm:gap-6 pb-8">
      {/* Low Stock Notification Alert */}
      {lowStock.length > 0 && homePrefs?.items.lowStockAlert !== false && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300/80 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 backdrop-blur-xs shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Low Inventory Alert:</strong> {lowStock.length} item{lowStock.length === 1 ? " is" : "s are"} below reorder level
              {" "}({lowStock.slice(0, 3).map((r) => r.name).join(", ")}{lowStock.length > 3 ? "…" : ""})
            </span>
          </div>
          <Link href="/reports/low-stock" className="shrink-0 text-xs font-bold underline hover:text-amber-700 dark:hover:text-amber-300">
            View stock report →
          </Link>
        </div>
      )}

      {/* Top Banner & Quick Shortcuts Header */}
      <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-card p-4 sm:p-6 shadow-sm">
        {/* Subtle decorative gold ambient glow */}
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#D4AF37]/5 blur-3xl" />
        
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4">
            <BrandLogo customLogoUrl={uploadedLogoUrl} size="lg" />
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37] text-[10px] uppercase font-bold tracking-wider py-0.5 px-2">
                  KLB JewelPro Enterprise
                </Badge>
                <span className="hidden sm:inline text-xs text-muted-foreground font-medium">·</span>
                <span className="hidden sm:inline text-xs text-muted-foreground font-medium">KalaburagiTech</span>
              </div>
              <h1 className="mt-1 text-xl sm:text-2xl font-extrabold tracking-tight text-foreground">
                {access?.organization?.name || "KLB JewelPro"}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm font-medium text-muted-foreground">
                {greeting}{firstName ? `, ${firstName}` : ""} · Daily jewellery operations and counter overview
              </p>
            </div>
          </div>

          {/* Action buttons & date */}
          <div className="flex flex-wrap items-center gap-2.5 lg:self-center">
            <div className="hidden sm:block text-right mr-2 text-xs">
              <p className="font-semibold text-foreground">
                {new Date().toLocaleDateString("en-IN", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "Asia/Kolkata",
                })}
              </p>
              <p className="text-[11px] text-muted-foreground">IST Timezone</p>
            </div>

            {!isViewOnly && (
              <Button
                asChild
                size="sm"
                className="h-9 rounded-xl bg-[#171717] hover:bg-black text-[#F2D58A] border border-[#D4AF37]/35 dark:bg-[#D4AF37] dark:hover:bg-[#C5A030] dark:text-black font-semibold shadow-xs transition-all"
              >
                <Link href="/sales/new">
                  <Plus className="h-4 w-4" />
                  <span>New Sale</span>
                  <span className="ml-1 rounded bg-black/40 px-1 py-0.2 text-[10px] font-mono text-[#F2D58A] dark:bg-black/20 dark:text-black">
                    F2
                  </span>
                </Link>
              </Button>
            )}

            {!isViewOnly && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-9 rounded-xl border-border/80 font-semibold hover:border-[#D4AF37]/50 shadow-xs"
              >
                <Link href="/purchases/new">
                  <ShoppingCart className="h-3.5 w-3.5 mr-1" />
                  <span>Purchase</span>
                  <span className="ml-1 rounded border border-border/80 px-1 py-0.2 text-[10px] font-mono text-muted-foreground">
                    F3
                  </span>
                </Link>
              </Button>
            )}

            <Button asChild variant="outline" size="sm" className="h-9 w-9 p-0 rounded-xl border-border/80" title="Sales Reports">
              <Link href="/reports/sales">
                <Printer className="h-4 w-4 text-muted-foreground" />
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {/* Live Gold/Silver Metal Rates Bar */}
      <MetalRateTicker currentRates={rates} />

      {/* Core Financial Metrics (Total Sales, Purchases, Receivables, Payables) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Today's Sales */}
        <Card className="rounded-2xl border-border/80 shadow-xs hover:border-[#D4AF37]/40 transition-colors">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Today's Sales
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Receipt className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-foreground">
              {formatPaise(totalSales)}
            </p>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Retail billing</span>
              {summary && summary.salesDeltaPercent !== null && summary.salesDeltaPercent !== 0 && (
                <span className={`inline-flex items-center gap-0.5 font-medium ${summary.salesDeltaPercent > 0 ? "text-emerald-600" : "text-rose-600"}`}>
                  {summary.salesDeltaPercent > 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                  {Math.abs(summary.salesDeltaPercent)}% vs y'day
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Today's Purchases */}
        <Card className="rounded-2xl border-border/80 shadow-xs hover:border-[#D4AF37]/40 transition-colors">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Today's Purchases
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <ShoppingCart className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-foreground">
              {formatPaise(totalPurchases)}
            </p>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Bullion & Ornaments</span>
              {summary && summary.purchasesDeltaPercent !== null && summary.purchasesDeltaPercent !== 0 && (
                <span className="text-[11px] font-medium text-muted-foreground">
                  {summary.purchasesDeltaPercent > 0 ? "+" : ""}{summary.purchasesDeltaPercent}%
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Total Receivables (Outstanding from Customers) */}
        <Card className="rounded-2xl border-border/80 shadow-xs hover:border-[#D4AF37]/40 transition-colors">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Total Receivables
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-[#D4AF37]">
                <ArrowDownRight className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-foreground">
              {formatPaise(totalReceivables)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground truncate">
              {totalReceivables === 0 ? "No pending receivables" : "Due from customers"}
            </p>
          </CardContent>
        </Card>

        {/* Total Payables (Outstanding to Suppliers) */}
        <Card className="rounded-2xl border-border/80 shadow-xs hover:border-[#D4AF37]/40 transition-colors">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Total Payables
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                <ArrowUpRight className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-foreground">
              {formatPaise(totalPayables)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground truncate">
              {totalPayables === 0 ? "No pending payables" : "Due to suppliers & karigars"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Sold Summary: Today, This Week, This Month, This Year */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          { key: "today", label: "Today" },
          { key: "week", label: "This Week" },
          { key: "month", label: "This Month" },
          { key: "year", label: `This Year${sold ? ` (${sold.yearLabel})` : ""}` },
        ] as const).map(({ key, label }) => {
          const p = sold?.[key];
          return (
            <Card key={key} className="rounded-2xl border-border/80 shadow-xs">
              <CardContent className="p-3.5 sm:p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Sales · {label}
                </p>
                <p className="mt-1 text-lg sm:text-xl font-bold tabular-nums text-foreground">
                  {p ? formatPaise(p.amountPaise) : "…"}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground truncate">
                  {p ? `${p.bills} bill${p.bills === 1 ? "" : "s"}` : "Loading…"}
                  {p && p.goldNetMg !== null && p.goldNetMg > 0 ? ` · Gold ${mgToGramsDisplay(p.goldNetMg)}g` : ""}
                  {p && p.silverNetMg !== null && p.silverNetMg > 0 ? ` · Silver ${mgToGramsDisplay(p.silverNetMg)}g` : ""}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Overdue and Upcoming Payment Reminders */}
      <DueRemindersCard />

      {/* Sales Trend Interactive Recharts Area Graph */}
      <Card className="rounded-2xl border-border/80 shadow-xs overflow-hidden">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm font-bold uppercase tracking-wider text-[#D4AF37]">
                Sales Performance
              </CardTitle>
              <Badge variant="outline" className="text-[10px] uppercase font-semibold text-muted-foreground">
                {summary?.timeframeLabel ?? timeframe}
              </Badge>
            </div>
            <p className="text-2xl font-extrabold text-foreground mt-1 tabular-nums">
              {formatPaise(summary?.timeframeSalesPaise ?? totalSales)}
            </p>
          </div>
          {/* Time Filter Select */}
          <div className="w-44">
            <Select value={timeframe} onValueChange={(v) => setTimeframe(v as typeof timeframe)}>
              <SelectTrigger className="h-9 text-xs rounded-xl font-medium border-border/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="week">Week (Last 7 Days)</SelectItem>
                <SelectItem value="month">Month (This Month)</SelectItem>
                <SelectItem value="quarter">Quarter (This Quarter)</SelectItem>
                <SelectItem value="half_year">Half-Year (6 Months)</SelectItem>
                <SelectItem value="year">Year (This Year)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="pt-2">
          <div className="h-60 w-full">
            {summary && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={
                    summary.trend.length > 0
                      ? summary.trend.map((t) => {
                          const d = new Date(t.date);
                          const label =
                            timeframe === "week"
                              ? d.toLocaleDateString("en-IN", { weekday: "short" })
                              : d.toLocaleDateString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                });
                          return {
                            date: label,
                            sales: t.salesPaise / 100,
                          };
                        })
                      : [
                          { date: "Mon", sales: 0 },
                          { date: "Tue", sales: 0 },
                          { date: "Wed", sales: 0 },
                          { date: "Thu", sales: totalSales / 100 },
                          { date: "Fri", sales: 0 },
                          { date: "Sat", sales: 0 },
                          { date: "Sun", sales: 0 },
                        ]
                  }
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="klbSaleColor" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#D4AF37" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} stroke="currentColor" opacity={0.6} />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="currentColor" opacity={0.6} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="rounded-xl border border-[#D4AF37]/40 bg-popover px-3 py-2 text-xs shadow-lg">
                            <p className="font-semibold text-foreground">{label}</p>
                            <p className="font-extrabold text-[#D4AF37] mt-0.5">
                              Sales : ₹{Number(payload[0].value).toLocaleString("en-IN")}
                            </p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="#D4AF37"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#klbSaleColor)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Recent Transactions & Invoices Table */}
      <Card className="rounded-2xl border-border/80 shadow-xs overflow-hidden">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-sm font-bold uppercase tracking-wider text-foreground">
              Recent Sales Invoices
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Latest finalized retail invoices from today
            </p>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-xs font-semibold text-[#D4AF37] hover:text-[#D4AF37]/80">
            <Link href="/sales/invoices">
              <span>View all invoices</span>
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-border/80 bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider font-semibold">
                <tr>
                  <th className="py-2.5 px-4">Invoice #</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {summary?.recentInvoices && summary.recentInvoices.length > 0 ? (
                  summary.recentInvoices.map((inv) => (
                    <tr key={inv._id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-foreground">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4 font-medium text-foreground">
                        {inv.customerName}
                      </td>
                      <td className="py-3 px-4 text-muted-foreground">
                        {new Date(inv.createdAt).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "Asia/Kolkata",
                        })}
                      </td>
                      <td className="py-3 px-4 text-right font-bold tabular-nums text-foreground">
                        {formatPaise(inv.totalPaise)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <Button asChild variant="outline" size="sm" className="h-7 px-2 text-[11px] rounded-lg">
                            <Link href={`/sales/invoices/${inv._id}/print`}>
                              <Printer className="h-3 w-3 mr-1" />
                              Print
                            </Link>
                          </Button>
                          <Button asChild variant="outline" size="sm" className="h-7 px-2 text-[11px] rounded-lg">
                            <Link href={`/sales/invoices/${inv._id}/print?autoShare=1`}>
                              <MessageCircle className="h-3 w-3 text-emerald-600" />
                            </Link>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted-foreground">
                      No sales recorded today yet. Use <strong>New Sale (F2)</strong> to create an invoice.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Daily Sales Receipts & Real-time Weight Stock */}
      <div className="grid items-stretch gap-5 lg:grid-cols-[1fr_1.2fr]">
        {/* Payment Receipts Breakdown */}
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold uppercase tracking-wider">
              Today's Receipts by Mode
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            {[
              ["Total Sales Today", summary ? formatPaise(summary.todaysSalesPaise) : "—"],
              ["Cash Receipts", payment("cash")],
              ["UPI / QR Scan", payment("upi")],
              ["Old Metal Trade-in", summary ? formatPaise(summary.todaysOldGoldExchangePaise) : "—"],
            ].map(([label, value], i) => (
              <div
                key={label}
                className={`rounded-xl border p-3.5 transition-all ${
                  i === 0
                    ? "border-[#D4AF37]/40 bg-gradient-to-br from-[#D4AF37]/15 to-[#D4AF37]/5 text-foreground"
                    : "border-border/70 bg-muted/20"
                }`}
              >
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                  {label}
                </p>
                <p className="mt-1.5 text-lg font-bold tabular-nums text-foreground">
                  {value}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Real-time Weight Stock Summary */}
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold uppercase tracking-wider">
              Real-time Weight Stock
            </CardTitle>
            <Badge variant="outline" className="border-[#D4AF37]/40 text-[#D4AF37] text-[10px] font-bold">
              Weight Pool
            </Badge>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4 border-b border-border/80 pb-3">
              <div className="rounded-xl border border-amber-300/40 bg-amber-500/5 p-3">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wide">
                  Total Gold Stock
                </p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
                  {summary ? mgToGramsDisplay(summary.goldStockMg) : "—"}
                  <span className="ml-1 text-xs font-semibold text-muted-foreground">g</span>
                </p>
              </div>
              <div className="rounded-xl border border-slate-300/40 bg-slate-500/5 p-3">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
                  Total Silver Stock
                </p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
                  {summary ? mgToGramsDisplay(summary.silverStockMg) : "—"}
                  <span className="ml-1 text-xs font-semibold text-muted-foreground">g</span>
                </p>
              </div>
            </div>
            <div className="mt-3 max-h-36 overflow-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[10px] text-muted-foreground uppercase tracking-wider border-b border-border/60">
                    <th className="py-1.5 text-left font-semibold">Purity Category</th>
                    <th className="text-left font-semibold">Metal</th>
                    <th className="text-right font-semibold">Net Weight (g)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {summary?.stockByPurity.map((row) => (
                    <tr key={row.purityId} className="hover:bg-muted/20">
                      <td className="py-1.5 font-semibold text-foreground">{row.label}</td>
                      <td className="capitalize text-muted-foreground">{row.metal}</td>
                      <td className="text-right font-bold tabular-nums text-foreground">
                        {mgToGramsDisplay(row.netWeightMg)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {summary?.stockByPurity.length === 0 && (
                <p className="py-3 text-xs text-muted-foreground text-center">
                  No stock entries yet. Create boxes in Box Management to organize ornaments.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Purity-wise Overview Card */}
      <PurityOverviewCard />

      {/* Box Management Quick Grid */}
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-sm font-bold uppercase tracking-wider">
              Serialized Box Inventory
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Quick access to active stock boxes
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-semibold">
            <Link href="/boxes">
              <span>Manage boxes</span>
              <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {boxes === undefined ? (
            <p className="text-xs text-muted-foreground">Loading boxes…</p>
          ) : boxes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center">
              <Boxes className="mx-auto h-8 w-8 text-muted-foreground/50" />
              <p className="mt-2 text-xs text-muted-foreground">No stock boxes configured yet.</p>
              <Link href="/boxes" className="mt-1 inline-block text-xs font-semibold text-[#D4AF37] hover:underline">
                Create your first stock box →
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
              {boxes.slice(0, 16).map((box) => (
                <Link
                  href="/boxes"
                  key={box._id}
                  className="group flex flex-col justify-between rounded-xl border border-border/80 bg-muted/20 p-2.5 transition hover:border-[#D4AF37]/60 hover:bg-accent/40"
                >
                  <div className="flex items-center justify-between">
                    <Boxes className="h-5 w-5 text-[#D4AF37] group-hover:scale-110 transition-transform" />
                    <span className="text-[10px] font-bold font-mono text-muted-foreground">
                      #{box.boxNumber}
                    </span>
                  </div>
                  <div className="mt-2 min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      {box.label || `Box ${box.boxNumber}`}
                    </p>
                    <p className="text-[11px] text-muted-foreground font-medium">
                      {box.itemCount ?? 0} pcs
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quick Action Navigation Bar */}
      <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          Quick Action Shortcuts
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {!isViewOnly && (
            <Button asChild className="h-11 rounded-xl bg-[#171717] text-white hover:bg-black dark:bg-[#D4AF37] dark:text-black dark:hover:bg-[#E5BE4A] font-semibold shadow-xs">
              <Link href="/sales/new">
                <Receipt className="h-4 w-4 mr-1 text-[#D4AF37] dark:text-black" />
                <span>F2 · New Retail Invoice</span>
              </Link>
            </Button>
          )}
          {!isViewOnly && (
            <Button asChild variant="outline" className="h-11 rounded-xl border-border/80 font-semibold hover:border-[#D4AF37]/50 shadow-xs">
              <Link href="/purchases/new">
                <ShoppingCart className="h-4 w-4 mr-1 text-[#D4AF37]" />
                <span>F3 · Supplier Purchase</span>
              </Link>
            </Button>
          )}
          {latest ? (
            <Button asChild variant="outline" className="h-11 rounded-xl border-border/80 font-semibold hover:border-[#D4AF37]/50 shadow-xs">
              <Link href={`/sales/invoices/${latest}/print?autoShare=1`}>
                <MessageCircle className="h-4 w-4 mr-1 text-emerald-600" />
                <span>F4 · Share Latest on WhatsApp</span>
              </Link>
            </Button>
          ) : (
            <Button disabled variant="outline" className="h-11 rounded-xl">
              <MessageCircle className="h-4 w-4 mr-1" />
              <span>Share after first invoice</span>
            </Button>
          )}
        </div>
      </div>

      {/* Bottom Shortcuts: Girvi Metal Loans & System Backup */}
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="outline" size="sm" className="rounded-xl border-border/80 text-xs font-semibold">
          <Link href="/girvi">
            <Landmark className="h-3.5 w-3.5 mr-1 text-[#D4AF37]" />
            Girvi Metal Loans
          </Link>
        </Button>
        {!isViewOnly && (
          <Button asChild variant="outline" size="sm" className="rounded-xl border-border/80 text-xs font-semibold">
            <Link href="/backup">
              <DatabaseBackup className="h-3.5 w-3.5 mr-1 text-[#D4AF37]" />
              Data Backup & Restore
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
