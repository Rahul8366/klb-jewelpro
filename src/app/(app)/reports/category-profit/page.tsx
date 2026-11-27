"use client";

import { Fragment, useState } from "react";
import { useQuery } from "convex/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CostWarning, PeriodPicker, ReportHeader, ReportTable, ViewSwitch, grams, usePeriod, type DateRange } from "@/components/report-kit";
import { PROFIT_VIEWS, VYAPAR_ITEM_COLUMNS, VYAPAR_NOTE, type ProfitView } from "@/lib/vyapar-profit";
import { downloadCsv } from "@/lib/csv-export";
import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

type Amounts = Record<(typeof VYAPAR_ITEM_COLUMNS)[number]["pick"] | "netPaise", number>;
const KEYS = [...VYAPAR_ITEM_COLUMNS.map((c) => c.pick), "netPaise"] as (keyof Amounts)[];
const zero = (): Amounts => Object.fromEntries(KEYS.map((k) => [k, 0])) as Amounts;
const add = (into: Amounts, from: Amounts) => KEYS.forEach((k) => (into[k] += from[k]));

function Money({ paise, signed }: { paise: number; signed?: boolean }) {
  return <span className={cn("tabular-nums", signed && (paise > 0 ? "text-emerald-600" : paise < 0 ? "text-red-600" : ""))}>{formatPaise(paise)}</span>;
}

function VyaparCategoryProfit({ range }: { range: DateRange }) {
  const items = useQuery(api.vyaparReports.itemProfitLoss, range);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const groups = items
    ? [...items.reduce((m, i) => {
        const g = m.get(i.category) ?? { category: i.category, totals: zero(), items: [] as typeof items };
        add(g.totals, i);
        g.items.push(i);
        return m.set(i.category, g);
      }, new Map<string, { category: string; totals: Amounts; items: NonNullable<typeof items> }>()).values()].sort((a, b) => a.category.localeCompare(b.category))
    : undefined;
  const grand = zero();
  groups?.forEach((g) => add(grand, g.totals));
  const toggle = (c: string) => setOpen((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });

  const exportCsv = () =>
    groups && downloadCsv("category-wise-profit-loss", ["Category Name", ...VYAPAR_ITEM_COLUMNS.map((c) => c.label), "Net Profit/Loss"],
      groups.map((g) => [g.category, ...KEYS.map((k) => g.totals[k] / 100)]));

  return (
    <div className="flex flex-col rounded-xl border bg-card shadow-xs">
      <div className="flex items-center justify-between p-3 print:hidden">
        <p className="font-semibold">Details</p>
        <button type="button" onClick={exportCsv} disabled={!groups?.length} className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50">Excel</button>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="whitespace-nowrap text-xs font-semibold uppercase">Category Name</TableHead>
              {VYAPAR_ITEM_COLUMNS.map((c) => <TableHead key={c.key} className="whitespace-nowrap text-right text-xs font-semibold uppercase">{c.label}</TableHead>)}
              <TableHead className="whitespace-nowrap text-right text-xs font-semibold uppercase">Net Profit/Loss</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups === undefined ? (
              <TableRow><TableCell colSpan={KEYS.length + 1} className="py-12 text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : groups.length === 0 ? (
              <TableRow><TableCell colSpan={KEYS.length + 1} className="py-16 text-center text-muted-foreground">No items to show</TableCell></TableRow>
            ) : (
              groups.map((g) => (
                <Fragment key={g.category}>
                  <TableRow className={cn("cursor-pointer font-semibold", open.has(g.category) && "bg-sky-50 dark:bg-sky-950/30")} onClick={() => toggle(g.category)}>
                    <TableCell className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {open.has(g.category) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        {g.category}
                      </span>
                    </TableCell>
                    {KEYS.map((k) => <TableCell key={k} className="text-right"><Money paise={g.totals[k]} signed={k === "netPaise"} /></TableCell>)}
                  </TableRow>
                  {open.has(g.category) && g.items.map((i) => (
                    <TableRow key={i.id} className="text-muted-foreground">
                      <TableCell className="whitespace-nowrap pl-10">{i.name}</TableCell>
                      {KEYS.map((k) => <TableCell key={k} className="text-right"><Money paise={i[k]} signed={k === "netPaise"} /></TableCell>)}
                    </TableRow>
                  ))}
                </Fragment>
              ))
            )}
          </TableBody>
          {groups && groups.length > 0 && (
            <TableFooter>
              <TableRow className="font-semibold">
                <TableCell>Total</TableCell>
                {KEYS.map((k) => <TableCell key={k} className="text-right"><Money paise={grand[k]} signed={k === "netPaise"} /></TableCell>)}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
      <div className="border-t p-3 text-xs text-muted-foreground">Click a category to see its items. {VYAPAR_NOTE}</div>
    </div>
  );
}

function CostCategoryProfit({ range }: { range: DateRange }) {
  const report = useQuery(api.partyReports.profitReports, range);
  const rows = report
    ? [...report.items.reduce((m, i) => {
        const c = m.get(i.category) ?? { category: i.category, qty: 0, weightMg: 0, salePaise: 0, costPaise: 0, profitPaise: 0 };
        c.qty += i.qty;
        c.weightMg += i.weightMg;
        c.salePaise += i.salePaise;
        c.costPaise += i.costPaise;
        c.profitPaise += i.profitPaise;
        return m.set(i.category, c);
      }, new Map<string, { category: string; qty: number; weightMg: number; salePaise: number; costPaise: number; profitPaise: number }>()).values()].sort((a, b) => b.profitPaise - a.profitPaise)
    : undefined;
  return (
    <>
      <ReportTable
        rows={rows}
        rowKey={(r) => r.category}
        csvName="category-wise-profit-loss-cost"
        columns={[
          { key: "cat", label: "Category", value: (r) => r.category },
          { key: "qty", label: "Sale Qty", value: (r) => r.qty, align: "right", total: true },
          { key: "wt", label: "Net Wt (g)", value: (r) => grams(r.weightMg), align: "right", total: true },
          { key: "sale", label: "Sale Amount", value: (r) => r.salePaise, money: true, align: "right", total: true },
          { key: "cost", label: "Cost", value: (r) => r.costPaise, money: true, align: "right", total: true },
          { key: "profit", label: "Profit (+) / Loss (-)", value: (r) => r.profitPaise, money: true, align: "right", total: true, signed: true },
        ]}
      />
      {report && report.linesWithoutCost > 0 && <CostWarning count={report.linesWithoutCost} />}
    </>
  );
}

export default function CategoryProfitPage() {
  const period = usePeriod();
  const [view, setView] = useState<ProfitView>("vyapar");
  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Item Category Wise Profit And Loss"
        description="Profit earned by each item category."
        controls={
          <>
            <PeriodPicker state={period} />
            <ViewSwitch value={view} onChange={setView} options={PROFIT_VIEWS} />
          </>
        }
      />
      {view === "vyapar" ? <VyaparCategoryProfit range={period.range} /> : <CostCategoryProfit range={period.range} />}
    </div>
  );
}
