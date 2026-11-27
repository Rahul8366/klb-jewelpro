"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { PeriodPicker, ReportHeader, ReportTable, usePeriod } from "@/components/report-kit";

export default function ExpenseCategoryReportPage() {
  const period = usePeriod();
  const all = useQuery(api.expenses.list);
  const rows = all
    ? [...all
        .filter((e) => e.expenseDate >= period.range.startDate && e.expenseDate <= period.range.endDate)
        .reduce((m, e) => {
          const c = m.get(e.category) ?? { category: e.category, count: 0, amountPaise: 0 };
          c.count += 1;
          c.amountPaise += e.amountPaise;
          return m.set(e.category, c);
        }, new Map<string, { category: string; count: number; amountPaise: number }>()).values()].sort((a, b) => b.amountPaise - a.amountPaise)
    : undefined;

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader title="Expense Category Report" description="Total spent under each expense category." controls={<PeriodPicker state={period} />} />
      <ReportTable
        rows={rows}
        rowKey={(c) => c.category}
        csvName="expense-category-report"
        columns={[
          { key: "cat", label: "Expense Category", value: (c) => c.category },
          { key: "count", label: "Entries", value: (c) => c.count, align: "right", total: true },
          { key: "amt", label: "Amount", value: (c) => c.amountPaise, money: true, align: "right", total: true },
        ]}
      />
    </div>
  );
}
