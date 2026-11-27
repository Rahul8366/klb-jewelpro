"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodPicker, ReportHeader, ReportTable, SummaryTiles, fmtDate, usePeriod } from "@/components/report-kit";

export default function LoanStatementPage() {
  const period = usePeriod("this-fy");
  const [lender, setLender] = useState<string | undefined>(undefined);
  const r = useQuery(api.vyaparReports.loanStatement, { ...period.range, ...(lender ? { lender } : {}) });

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Loan Statement"
        description="Loans taken by the shop (entered under Capital, Loans & Assets): money received, repaid and interest, with the balance still owed."
        controls={
          <>
            <PeriodPicker state={period} />
            <Select value={r?.lender ?? ""} onValueChange={setLender} disabled={!r?.lenders.length}>
              <SelectTrigger className="h-9 w-56" aria-label="Loan account"><SelectValue placeholder="No loan accounts" /></SelectTrigger>
              <SelectContent>
                {r?.lenders.map((l) => <SelectItem key={l.name} value={l.name}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        }
      />
      {r && r.lender && (
        <SummaryTiles
          tiles={[
            { label: "Opening Balance", paise: r.openingPaise, tone: "blue" },
            { label: "Interest Paid", paise: r.rows.reduce((a, x) => a + x.interestPaise, 0), tone: "red" },
            { label: "Closing Balance", paise: r.closingPaise, tone: "amber" },
          ]}
        />
      )}
      <ReportTable
        rows={r?.rows}
        rowKey={(x) => x.id}
        csvName="loan-statement"
        empty={r && !r.lender ? "No loans recorded. Add one under Cash & Bank → Capital, Loans & Assets." : "No loan entries in this period"}
        columns={[
          { key: "date", label: "Date", value: (x) => x.date, render: (x) => fmtDate(x.date) },
          { key: "type", label: "Type", value: (x) => x.txnType },
          { key: "desc", label: "Description", value: (x) => x.description },
          { key: "inc", label: "Amount Received", value: (x) => x.increasePaise, money: true, align: "right", total: true },
          { key: "dec", label: "Amount Repaid", value: (x) => x.decreasePaise, money: true, align: "right", total: true },
          { key: "int", label: "Interest", value: (x) => x.interestPaise, money: true, align: "right", total: true },
          { key: "bal", label: "Balance", value: (x) => x.balancePaise, money: true, align: "right" },
        ]}
      />
    </div>
  );
}
