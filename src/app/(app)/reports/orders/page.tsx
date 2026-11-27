"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodPicker, ReportHeader, ReportTable, fmtDate, usePeriod } from "@/components/report-kit";

export default function OrdersReportPage() {
  const period = usePeriod();
  const [type, setType] = useState("all");
  const rows = useQuery(api.vyaparReports.orders, period.range)?.list.filter((r) => type === "all" || r.txnType === type);

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Sale / Purchase Orders"
        description="Every sale order and purchase order in the period with its advance and balance."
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
        csvName="sale-purchase-orders"
        columns={[
          { key: "date", label: "Date", value: (r) => r.date, render: (r) => fmtDate(r.date) },
          { key: "no", label: "Order No.", value: (r) => r.orderNumber },
          { key: "party", label: "Party Name", value: (r) => r.partyName },
          { key: "type", label: "Type", value: (r) => r.txnType },
          { key: "total", label: "Total", value: (r) => r.totalPaise, money: true, align: "right", total: true },
          { key: "adv", label: "Advance", value: (r) => r.advancePaise, money: true, align: "right", total: true },
          { key: "bal", label: "Balance", value: (r) => r.balancePaise, money: true, align: "right", total: true },
        ]}
      />
    </div>
  );
}
