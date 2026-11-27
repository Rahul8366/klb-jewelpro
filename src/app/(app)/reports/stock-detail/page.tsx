"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { PeriodPicker, ReportHeader, ReportTable, usePeriod } from "@/components/report-kit";

const qty = (n: number, unit: string) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${unit}`;

export default function StockDetailPage() {
  const period = usePeriod();
  const rows = useQuery(api.vyaparReports.stockDetail, period.range);

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Stock Detail"
        description="For each item: stock at the start, what came in and went out during the period, and stock at the end. Gram items count in grams, others in pieces."
        controls={<PeriodPicker state={period} />}
      />
      <ReportTable
        rows={rows}
        rowKey={(r) => r.id}
        csvName="stock-detail"
        columns={[
          { key: "name", label: "Item Name", value: (r) => r.name },
          { key: "cat", label: "Category", value: (r) => r.category },
          { key: "open", label: "Beginning Qty", value: (r) => r.openingQty, align: "right", render: (r) => qty(r.openingQty, r.unit) },
          { key: "in", label: "Qty In (Purchase)", value: (r) => r.purchaseQty, align: "right", render: (r) => qty(r.purchaseQty, r.unit) },
          { key: "pa", label: "Purchase Amount", value: (r) => r.purchasePaise, money: true, align: "right", total: true },
          { key: "out", label: "Qty Out (Sale)", value: (r) => r.saleQty, align: "right", render: (r) => qty(r.saleQty, r.unit) },
          { key: "sa", label: "Sale Amount", value: (r) => r.salePaise, money: true, align: "right", total: true },
          { key: "adj", label: "Adjustment Qty", value: (r) => r.adjustmentQty, align: "right", render: (r) => qty(r.adjustmentQty, r.unit) },
          { key: "close", label: "Closing Qty", value: (r) => r.closingQty, align: "right", render: (r) => qty(r.closingQty, r.unit) },
        ]}
        footerNote="Adjustment Qty covers opening stock, stock adjustments, box changes and anything else that is not a sale or purchase bill. Returns are netted into Qty In / Qty Out."
      />
    </div>
  );
}
