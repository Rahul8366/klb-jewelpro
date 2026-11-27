"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CostWarning, PeriodPicker, ReportHeader, ReportTable, SummaryTiles, fmtDate, grams, usePeriod } from "@/components/report-kit";
import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

const signed = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-red-600" : "");

export default function BillProfitPage() {
  const period = usePeriod();
  const [party, setParty] = useState("all");
  const [shownId, setShownId] = useState<string | null>(null);
  const report = useQuery(api.partyReports.profitReports, period.range);
  const parties = [...new Map((report?.bills ?? []).map((b) => [b.partyId, b.partyName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const bills = report?.bills.filter((b) => party === "all" || b.partyId === party);
  const shown = report?.bills.find((b) => b.id === shownId);

  return (
    <div className="flex flex-col gap-4">
      <ReportHeader
        title="Profit On Sale Invoices"
        description="Profit on every sale invoice: sale value (before GST, after discount) minus purchase cost."
        controls={
          <>
            <PeriodPicker state={period} />
            <Select value={party} onValueChange={setParty}>
              <SelectTrigger className="h-9 w-52" aria-label="Party filter"><SelectValue placeholder="Party filter" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Parties</SelectItem>
                {parties.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        }
      />
      {bills && (
        <SummaryTiles
          tiles={[
            { label: "Total Sale Amount", paise: bills.reduce((a, b) => a + b.totalPaise, 0), tone: "blue" },
            { label: "Total Cost", paise: bills.reduce((a, b) => a + b.costPaise, 0), tone: "amber" },
            { label: "Total Profit (+) / Loss (-)", paise: bills.reduce((a, b) => a + b.profitPaise, 0), tone: "green" },
          ]}
        />
      )}
      <ReportTable
        rows={bills}
        rowKey={(r) => r.id}
        csvName="bill-wise-profit"
        columns={[
          { key: "date", label: "Date", value: (r) => r.date, render: (r) => fmtDate(r.date) },
          { key: "inv", label: "Invoice No.", value: (r) => r.invoiceNumber },
          { key: "party", label: "Party", value: (r) => r.partyName },
          { key: "total", label: "Total Sale Amount", value: (r) => r.totalPaise, money: true, align: "right", total: true },
          { key: "sale", label: "Sale Value (pre-GST)", value: (r) => r.salePaise, money: true, align: "right", total: true },
          { key: "cost", label: "Cost", value: (r) => r.costPaise, money: true, align: "right", total: true },
          { key: "profit", label: "Profit (+) / Loss (-)", value: (r) => r.profitPaise, money: true, align: "right", total: true, signed: true },
          {
            key: "details", label: "Details", value: () => "",
            render: (r) => <button type="button" className="font-medium text-sky-600 hover:underline print:hidden" onClick={() => setShownId(r.id)}>Show &gt;</button>,
          },
        ]}
      />
      {report && report.linesWithoutCost > 0 && <CostWarning count={report.linesWithoutCost} />}

      <Dialog open={!!shown} onOpenChange={(o) => !o && setShownId(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Invoice {shown?.invoiceNumber} · {shown?.partyName}</DialogTitle>
          </DialogHeader>
          {shown && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Net Wt (g)</TableHead>
                    <TableHead className="text-right">Sale Value</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead className="text-right">Profit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.lines.map((l, i) => (
                    <TableRow key={i}>
                      <TableCell>{l.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                      <TableCell className="text-right tabular-nums">{grams(l.weightMg)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatPaise(l.salePaise)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatPaise(l.costPaise)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", signed(l.profitPaise))}>{formatPaise(l.profitPaise)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell colSpan={3}>Total</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPaise(shown.salePaise)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPaise(shown.costPaise)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", signed(shown.profitPaise))}>{formatPaise(shown.profitPaise)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
