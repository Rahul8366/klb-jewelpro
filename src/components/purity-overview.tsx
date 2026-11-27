"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatPaise } from "@/lib/money";
import { mgToGramsDisplay } from "@/lib/jewelry-calc";

type Period = "today" | "week" | "month" | "year";
const PERIOD_LABEL: Record<Period, string> = { today: "Today", week: "This week", month: "This month", year: "This year" };

/** Fine (pure metal) weight: net weight × purity. */
function fineMg(netMg: number, purityBasisPoints: number | null) {
  return purityBasisPoints ? Math.round((netMg * purityBasisPoints) / 10000) : null;
}

/**
 * Home: purity-wise overview of gold and silver. Stock in hand per purity
 * (24K, 22K, Silver 925…) and what was sold in the chosen period, with
 * metal / purity / period filters.
 */
export function PurityOverviewCard() {
  const [period, setPeriod] = useState<Period>("today");
  const [metal, setMetal] = useState<"all" | "gold" | "silver">("all");
  const [purity, setPurity] = useState("all");
  const rows = useQuery(api.dashboard.purityOverview, { period });

  const byMetal = rows?.filter((r) => metal === "all" || r.metal === metal) ?? [];
  const shown = byMetal.filter((r) => purity === "all" || r.key === purity);
  const total = (metalKey: "gold" | "silver") => {
    const list = shown.filter((r) => r.metal === metalKey);
    return {
      stockGrossMg: list.reduce((s, r) => s + r.stockGrossMg, 0),
      stockNetMg: list.reduce((s, r) => s + r.stockNetMg, 0),
      stockFineMg: list.reduce((s, r) => s + (fineMg(r.stockNetMg, r.purityBasisPoints) ?? 0), 0),
      stockPieces: list.reduce((s, r) => s + r.stockPieces, 0),
      soldNetMg: list.reduce((s, r) => s + r.soldNetMg, 0),
      soldAmountPaise: list.reduce((s, r) => s + r.soldAmountPaise, 0),
    };
  };
  const g = (mg: number) => mgToGramsDisplay(mg);
  const pickedLabel = purity === "all" ? "" : shown[0]?.label;
  // With one purity picked, only its metal's tile is shown.
  const tileMetals = (["gold", "silver"] as const).filter((m) => (metal === "all" || metal === m) && (purity === "all" || shown[0]?.metal === m));

  return (
    <Card className="gap-4 shadow-sm">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-sm uppercase tracking-wide">Purity-wise gold &amp; silver</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={metal} onValueChange={(v) => { setMetal(v as typeof metal); setPurity("all"); }}>
            <SelectTrigger className="h-8 w-32 text-xs" aria-label="Metal"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Gold &amp; Silver</SelectItem>
              <SelectItem value="gold">Gold</SelectItem>
              <SelectItem value="silver">Silver</SelectItem>
            </SelectContent>
          </Select>
          <Select value={purity} onValueChange={setPurity}>
            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Purity"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All purities</SelectItem>
              {byMetal.map((r) => (
                <SelectItem key={r.key} value={r.key}>
                  {r.label}{r.metal && !r.label.toLowerCase().includes(r.metal) ? ` · ${r.metal === "gold" ? "Gold" : "Silver"}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
            <SelectTrigger className="h-8 w-36 text-xs" aria-label="Sold in"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => <SelectItem key={p} value={p}>Sold {PERIOD_LABEL[p].toLowerCase()}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {tileMetals.map((m) => {
            const t = total(m);
            return (
              <div key={m} className={`rounded-lg border p-4 ${m === "gold" ? "border-amber-400/40 bg-amber-50/60 dark:bg-amber-500/5" : "bg-muted/30"}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{m === "gold" ? "Gold" : "Silver"}{pickedLabel ? ` · ${pickedLabel}` : ""}</p>
                <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <span className="text-muted-foreground">In stock (net)</span>
                  <span className="text-right font-semibold tabular-nums">{rows ? `${g(t.stockNetMg)} g` : "—"}</span>
                  <span className="text-muted-foreground">Gross · pcs</span>
                  <span className="text-right tabular-nums">{rows ? `${g(t.stockGrossMg)} g · ${t.stockPieces}` : "—"}</span>
                  <span className="text-muted-foreground">Fine weight</span>
                  <span className="text-right tabular-nums">{rows ? `${g(t.stockFineMg)} g` : "—"}</span>
                  <span className="text-muted-foreground">Sold {PERIOD_LABEL[period].toLowerCase()}</span>
                  <span className="text-right tabular-nums">{rows ? `${g(t.soldNetMg)} g · ${formatPaise(t.soldAmountPaise)}` : "—"}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="max-h-72 overflow-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Purity</th>
                <th className="px-2 text-right">Stock gross (g)</th>
                <th className="px-2 text-right">Stock net (g)</th>
                <th className="px-2 text-right">Fine (g)</th>
                <th className="px-2 text-right">Pcs</th>
                <th className="px-2 text-right">Sold net (g)</th>
                <th className="px-2 text-right">Sold pcs</th>
                <th className="px-3 text-right">Sold amount</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const fine = fineMg(r.stockNetMg, r.purityBasisPoints);
                return (
                  <tr key={r.key} className="border-t">
                    <td className="px-3 py-2">
                      <span className="font-medium">{r.label}</span>
                      <span className="ml-1.5 text-xs capitalize text-muted-foreground">{r.metal ?? ""}{r.purityBasisPoints ? ` · ${(r.purityBasisPoints / 100).toFixed(1)}%` : ""}</span>
                    </td>
                    <td className="px-2 text-right tabular-nums">{g(r.stockGrossMg)}</td>
                    <td className="px-2 text-right font-medium tabular-nums">{g(r.stockNetMg)}</td>
                    <td className="px-2 text-right tabular-nums text-muted-foreground">{fine === null ? "—" : g(fine)}</td>
                    <td className="px-2 text-right tabular-nums">{r.stockPieces}</td>
                    <td className="px-2 text-right tabular-nums">{g(r.soldNetMg)}</td>
                    <td className="px-2 text-right tabular-nums">{r.soldPieces}</td>
                    <td className="px-3 text-right font-medium tabular-nums">{formatPaise(r.soldAmountPaise)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows === undefined && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
          {rows && shown.length === 0 && <p className="p-3 text-sm text-muted-foreground">No stock or sales for this choice.</p>}
        </div>
        <p className="text-xs text-muted-foreground">Stock is what is in the boxes now (plus loose GST item stock). Fine weight = net weight × purity. Stock whose item has no purity shows as &ldquo;Purity not set&rdquo;.</p>
      </CardContent>
    </Card>
  );
}
