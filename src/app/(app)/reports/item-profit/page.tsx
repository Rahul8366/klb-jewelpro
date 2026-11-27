"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { CheckFilter, CostWarning, PeriodPicker, ReportHeader, ReportTable, SummaryTiles, ViewSwitch, grams, usePeriod, type DateRange } from "@/components/report-kit";
import { PROFIT_VIEWS, VYAPAR_ITEM_COLUMNS, VYAPAR_NOTE, type ProfitView as View } from "@/lib/vyapar-profit";

function VyaparItemProfit({ range }: { range: DateRange }) {
  const [havingSale, setHavingSale] = useState(false);
  const rows = useQuery(api.vyaparReports.itemProfitLoss, range)?.filter((r) => !havingSale || r.salePaise !== 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <CheckFilter label="Items Having Sale" checked={havingSale} onChange={setHavingSale} />
      </div>
      {rows && <SummaryTiles tiles={[{ label: "Total Amount (Net Profit / Loss)", paise: rows.reduce((a, r) => a + r.netPaise, 0), tone: "green" }]} />}
      <ReportTable
        rows={rows}
        rowKey={(r) => r.id}
        csvName="item-wise-profit-loss"
        columns={[
          { key: "name", label: "Item Name", value: (r) => r.name },
          ...VYAPAR_ITEM_COLUMNS.map((c) => ({ key: c.key, label: c.label, value: (r: NonNullable<typeof rows>[number]) => r[c.pick], money: true, align: "right" as const, total: true })),
          { key: "net", label: "Net Profit/Loss", value: (r) => r.netPaise, money: true, align: "right", total: true, signed: true },
        ]}
        footerNote={VYAPAR_NOTE}
      />
    </>
  );
}

function CostItemProfit({ range }: { range: DateRange }) {
  const report = useQuery(api.partyReports.profitReports, range);
  const rows = report?.items;
  return (
    <>
      {rows && (
        <SummaryTiles
          tiles={[
            { label: "Total Sale (pre-GST)", paise: rows.reduce((a, r) => a + r.salePaise, 0), tone: "blue" },
            { label: "Total Cost", paise: rows.reduce((a, r) => a + r.costPaise, 0), tone: "amber" },
            { label: "Total Profit (+) / Loss (-)", paise: rows.reduce((a, r) => a + r.profitPaise, 0), tone: "green" },
          ]}
        />
      )}
      <ReportTable
        rows={rows}
        rowKey={(r) => r.id}
        csvName="item-wise-profit-loss-cost"
        columns={[
          { key: "name", label: "Item Name", value: (r) => r.name },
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

export default function ItemProfitPage() {
  const period = usePeriod();
  const [view, setView] = useState<View>("vyapar");
  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Item Wise Profit And Loss"
        description={view === "vyapar" ? "Vyapar's method: sales and purchases of each item, adjusted for opening and closing stock." : "Sale value of each item minus the purchase cost of what was sold."}
        controls={
          <>
            <PeriodPicker state={period} />
            <ViewSwitch value={view} onChange={setView} options={PROFIT_VIEWS} />
          </>
        }
      />
      {view === "vyapar" ? <VyaparItemProfit range={period.range} /> : <CostItemProfit range={period.range} />}
    </div>
  );
}
