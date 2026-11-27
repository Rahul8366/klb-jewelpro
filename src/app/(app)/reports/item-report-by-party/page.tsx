"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodPicker, ReportHeader, ReportTable, usePeriod } from "@/components/report-kit";

const qty = (n: number, unit: string) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${unit}`;

export default function ItemReportByPartyPage() {
  const period = usePeriod();
  const [party, setParty] = useState("all");
  const parties = useQuery(api.partyReports.allParties);
  const rows = useQuery(api.vyaparReports.itemReportByParty, { ...period.range, ...(party === "all" ? {} : { party }) });

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Item Report By Party"
        description="Quantity and amount of each item sold to and bought from a party (returns deducted)."
        controls={
          <>
            <PeriodPicker state={period} />
            <Select value={party} onValueChange={setParty}>
              <SelectTrigger className="h-9 w-56" aria-label="Party"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Parties</SelectItem>
                <SelectGroup>
                  <SelectLabel>Customers</SelectLabel>
                  {parties?.filter((p) => p.partyType === "customer").map((p) => <SelectItem key={p.id} value={`c:${p.id}`}>{p.name}</SelectItem>)}
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Suppliers</SelectLabel>
                  {parties?.filter((p) => p.partyType === "supplier").map((p) => <SelectItem key={p.id} value={`s:${p.id}`}>{p.name}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </>
        }
      />
      <ReportTable
        rows={rows}
        rowKey={(r) => r.id}
        csvName="item-report-by-party"
        columns={[
          { key: "name", label: "Item Name", value: (r) => r.name },
          { key: "sq", label: "Sale Quantity", value: (r) => r.saleQty, align: "right", render: (r) => qty(r.saleQty, r.unit) },
          { key: "sa", label: "Sale Amount", value: (r) => r.salePaise, money: true, align: "right", total: true },
          { key: "pq", label: "Purchase Quantity", value: (r) => r.purchaseQty, align: "right", render: (r) => qty(r.purchaseQty, r.unit) },
          { key: "pa", label: "Purchase Amount", value: (r) => r.purchasePaise, money: true, align: "right", total: true },
        ]}
      />
    </div>
  );
}
