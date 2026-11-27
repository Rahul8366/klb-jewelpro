"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodPicker, ReportHeader, ReportTable, fmtDate, usePeriod } from "@/components/report-kit";

export default function ItemDetailPage() {
  const period = usePeriod();
  const items = useQuery(api.stockReports.itemStock, {});
  const [picked, setPicked] = useState<string | null>(null);
  const productId = (picked ?? items?.[0]?.id) as Id<"products"> | undefined;
  const report = useQuery(api.vyaparReports.itemDetail, productId ? { ...period.range, productId } : "skip");
  const fmt = (n: number) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${report?.unit ?? ""}`;

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Item Detail"
        description="One item, day by day: quantity sold, purchased and adjusted, and the stock left at the end of each day."
        controls={
          <>
            <PeriodPicker state={period} />
            <Select value={productId ?? ""} onValueChange={setPicked}>
              <SelectTrigger className="h-9 w-56" aria-label="Item"><SelectValue placeholder="Choose an item" /></SelectTrigger>
              <SelectContent>
                {items?.map((i) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        }
      />
      {report && (
        <div className="flex flex-wrap gap-6 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs">
          <span>Opening Qty: <b className="tabular-nums">{fmt(report.openingQty)}</b></span>
          <span>Closing Qty: <b className="tabular-nums">{fmt(report.closingQty)}</b></span>
        </div>
      )}
      <ReportTable
        rows={productId ? report?.rows : []}
        rowKey={(r) => String(r.date)}
        csvName="item-detail"
        empty={productId ? "No stock movement for this item in the period" : "Add an item first"}
        columns={[
          { key: "date", label: "Date", value: (r) => r.date, render: (r) => fmtDate(r.date) },
          { key: "sale", label: "Sale Quantity", value: (r) => r.saleQty, align: "right", total: true },
          { key: "purchase", label: "Purchase Quantity", value: (r) => r.purchaseQty, align: "right", total: true },
          { key: "adj", label: "Adjustment Quantity", value: (r) => r.adjustmentQty, align: "right", total: true },
          { key: "close", label: "Closing Quantity", value: (r) => r.closingQty, align: "right" },
        ]}
      />
    </div>
  );
}
