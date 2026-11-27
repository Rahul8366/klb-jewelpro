"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodPicker, ReportHeader, ReportTable, grams, usePeriod } from "@/components/report-kit";

export default function OrderItemsReportPage() {
  const period = usePeriod();
  const [type, setType] = useState("all");
  const rows = useQuery(api.vyaparReports.orders, period.range)?.items.filter((r) => type === "all" || r.txnType === type);

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Sale / Purchase Order Item"
        description="Quantity, weight and amount of each item ordered in the period."
        controls={
          <>
            <PeriodPicker state={period} />
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="h-9 w-44" aria-label="Order type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Orders</SelectItem>
                <SelectItem value="Sale Order">Sale Orders</SelectItem>
                <SelectItem value="Purchase Order">Purchase Orders</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
      />
      <ReportTable
        rows={rows}
        rowKey={(r) => r.id}
        csvName="sale-purchase-order-items"
        columns={[
          { key: "name", label: "Item Name", value: (r) => r.name },
          { key: "type", label: "Order Type", value: (r) => r.txnType },
          { key: "qty", label: "Quantity (pcs)", value: (r) => r.qty, align: "right", total: true },
          { key: "wt", label: "Weight (g)", value: (r) => grams(r.weightMg), align: "right", total: true },
          { key: "amt", label: "Amount", value: (r) => r.amountPaise, money: true, align: "right", total: true },
        ]}
      />
    </div>
  );
}
