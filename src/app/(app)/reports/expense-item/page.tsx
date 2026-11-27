"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { PeriodPicker, ReportHeader, ReportTable, usePeriod } from "@/components/report-kit";

/** Expenses carry no item lines, so the expense "item" is its description (blank: the category). */
export default function ExpenseItemReportPage() {
  const period = usePeriod();
  const all = useQuery(api.expenses.list);
  const rows = all
    ? [...all
        .filter((e) => e.expenseDate >= period.range.startDate && e.expenseDate <= period.range.endDate)
        .reduce((m, e) => {
          const item = e.description?.trim() || e.category;
          const key = `${item.toLowerCase()}|${e.category}`;
          const r = m.get(key) ?? { key, item, category: e.category, count: 0, amountPaise: 0 };
          r.count += 1;
          r.amountPaise += e.amountPaise;
          return m.set(key, r);
        }, new Map<string, { key: string; item: string; category: string; count: number; amountPaise: number }>()).values()].sort((a, b) => b.amountPaise - a.amountPaise)
    : undefined;

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader title="Expense Item Report" description="Total spent on each expense item (the description typed on the expense)." controls={<PeriodPicker state={period} />} />
      <ReportTable
        rows={rows}
        rowKey={(r) => r.key}
        csvName="expense-item-report"
        columns={[
          { key: "item", label: "Expense Item", value: (r) => r.item },
          { key: "cat", label: "Category", value: (r) => r.category },
          { key: "count", label: "Qty (Entries)", value: (r) => r.count, align: "right", total: true },
          { key: "amt", label: "Amount", value: (r) => r.amountPaise, money: true, align: "right", total: true },
        ]}
      />
    </div>
  );
}
