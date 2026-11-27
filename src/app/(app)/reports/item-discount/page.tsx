"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { PeriodPicker, ReportHeader, ReportTable, SummaryTiles, usePeriod } from "@/components/report-kit";

export default function ItemWiseDiscountPage() {
  const period = usePeriod();
  const rows = useQuery(api.vyaparReports.itemWiseDiscount, period.range);

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader title="Item Wise Discount" description="Discount given on each item: the line discount plus its share of the bill discount." controls={<PeriodPicker state={period} />} />
      {rows && (
        <SummaryTiles
          tiles={[
            { label: "Total Sale Amount", paise: rows.reduce((a, r) => a + r.salePaise, 0), tone: "blue" },
            { label: "Total Discount", paise: rows.reduce((a, r) => a + r.discountPaise, 0), tone: "amber" },
          ]}
        />
      )}
      <ReportTable
        rows={rows}
        rowKey={(r) => r.id}
        csvName="item-wise-discount"
        columns={[
          { key: "name", label: "Item Name", value: (r) => r.name },
          { key: "qty", label: "Total Qty Sold", value: (r) => r.qty, align: "right", render: (r) => `${r.qty.toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${r.unit}` },
          { key: "sale", label: "Total Sale Amount", value: (r) => r.salePaise, money: true, align: "right", total: true },
          { key: "disc", label: "Total Discount Amount", value: (r) => r.discountPaise, money: true, align: "right", total: true },
          { key: "avg", label: "Avg. Discount (%)", value: (r) => r.avgDiscountPercent, align: "right", render: (r) => `${r.avgDiscountPercent.toFixed(2)}%` },
        ]}
      />
    </div>
  );
}
