"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Equal, Plus } from "lucide-react";
import { PeriodPicker, ReportHeader, ReportTable, fmtDate, grams, usePeriod } from "@/components/report-kit";
import { formatPaise } from "@/lib/money";

function Card({ label, paise, className }: { label: string; paise: number; className: string }) {
  return (
    <div className={`min-w-40 rounded-xl px-4 py-3 ${className}`}>
      <p className="text-sm">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{formatPaise(paise)}</p>
    </div>
  );
}

/** Vyapar's Purchase report: Paid + Unpaid = Total, then every purchase bill, then supplier and purity totals. */
export default function PurchaseReportsPage() {
  const period = usePeriod();
  const bills = useQuery(api.vyaparReports.purchaseBills, period.range);
  const report = useQuery(api.reports.getPurchaseReport, period.range);
  const sign = (b: { txnType: string }) => (b.txnType === "Purchase Return" ? -1 : 1);
  const total = bills?.reduce((a, b) => a + sign(b) * b.totalPaise, 0) ?? 0;
  const unpaid = bills?.reduce((a, b) => a + sign(b) * b.balancePaise, 0) ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader title="Purchase Bills" description="Every purchase bill and purchase return in the period." controls={<PeriodPicker state={period} />} />
      {bills && (
        <div className="flex flex-wrap items-center gap-3">
          <Card label="Paid" paise={total - unpaid} className="bg-teal-100 text-teal-950 dark:bg-teal-950/50 dark:text-teal-200" />
          <Plus className="h-5 w-5 text-muted-foreground" />
          <Card label="Unpaid" paise={unpaid} className="bg-sky-100 text-sky-950 dark:bg-sky-950/50 dark:text-sky-200" />
          <Equal className="h-5 w-5 text-muted-foreground" />
          <Card label="Total" paise={total} className="bg-amber-200 text-amber-950 dark:bg-amber-950/50 dark:text-amber-200" />
        </div>
      )}
      <ReportTable
        rows={bills}
        rowKey={(b) => b.id}
        csvName="purchase-bills"
        columns={[
          { key: "date", label: "Date", value: (b) => b.date, render: (b) => fmtDate(b.date) },
          { key: "inv", label: "Invoice No.", value: (b) => b.invoiceNumber },
          { key: "sup", label: "Supplier Bill No.", value: (b) => b.supplierBillNumber },
          { key: "party", label: "Party Name", value: (b) => b.partyName },
          { key: "type", label: "Transaction Type", value: (b) => b.txnType },
          { key: "pay", label: "Payment Type", value: (b) => b.paymentType },
          { key: "amt", label: "Amount", value: (b) => b.totalPaise, money: true, align: "right", total: true },
          { key: "bal", label: "Balance Due", value: (b) => b.balancePaise, money: true, align: "right", total: true },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ReportTable
          rows={report?.bySupplier}
          rowKey={(s) => s.name}
          csvName="purchase-by-supplier"
          columns={[
            { key: "name", label: "Supplier", value: (s) => s.name },
            { key: "count", label: "Invoices", value: (s) => s.count, align: "right", total: true },
            { key: "total", label: "Total", value: (s) => s.totalPaise, money: true, align: "right", total: true },
          ]}
        />
        <ReportTable
          rows={report?.byPurity}
          rowKey={(p) => p.label}
          csvName="purchase-by-purity"
          columns={[
            { key: "label", label: "Purity", value: (p) => p.label },
            { key: "wt", label: "Net Weight (g)", value: (p) => grams(p.netWeightMg), align: "right", total: true },
          ]}
        />
      </div>
    </div>
  );
}
