"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { PeriodPicker, ReportHeader, ReportTable, usePeriod } from "@/components/report-kit";
import { gstRateSummary, type GstRateRow } from "@/lib/sales-register";

const columns = [
  { key: "rate", label: "GST Rate", value: (r: GstRateRow) => r.rateBasisPoints, align: "right" as const, render: (r: GstRateRow) => `${(r.rateBasisPoints / 100).toFixed(2)}%` },
  { key: "bills", label: "Bills", value: (r: GstRateRow) => r.bills, align: "right" as const, total: true },
  { key: "taxable", label: "Taxable Value", value: (r: GstRateRow) => r.taxablePaise, money: true, align: "right" as const, total: true },
  { key: "igst", label: "IGST", value: (r: GstRateRow) => r.igstPaise, money: true, align: "right" as const, total: true },
  { key: "cgst", label: "CGST", value: (r: GstRateRow) => r.cgstPaise, money: true, align: "right" as const, total: true },
  { key: "sgst", label: "SGST", value: (r: GstRateRow) => r.sgstPaise, money: true, align: "right" as const, total: true },
  { key: "tax", label: "Total Tax", value: (r: GstRateRow) => r.taxPaise, money: true, align: "right" as const, total: true },
];

export default function GstRateReportPage() {
  const period = usePeriod();
  const lines = useQuery(api.sales.exportLines, { documentType: "sales_invoice", from: period.range.startDate, to: period.range.endDate });
  const sales = useMemo(() => (lines ? gstRateSummary(lines) : undefined), [lines]);
  const purchases = useQuery(api.vyaparReports.purchaseGstRates, period.range);

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader title="GST Rate Report" description="Taxable value and GST at each rate, for sales and for purchases." controls={<PeriodPicker state={period} />} />
      <h2 className="text-base font-semibold">Sale (GST bills)</h2>
      <ReportTable rows={sales} rowKey={(r) => `s${r.rateBasisPoints}`} csvName="gst-rate-report-sale" columns={columns} empty="No GST sale bills in this period" />
      <h2 className="text-base font-semibold">Purchase</h2>
      <ReportTable
        rows={purchases}
        rowKey={(r) => `p${r.rateBasisPoints}`}
        csvName="gst-rate-report-purchase"
        columns={columns}
        empty="No purchase bills in this period"
        footerNote="A purchase bill stores one GST amount, so its rate is worked out as GST ÷ taxable value (to the nearest 0.25%). Purchase returns are subtracted."
      />
    </div>
  );
}
