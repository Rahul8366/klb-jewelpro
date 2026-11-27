"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { BarChart3, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { DateRangePicker, defaultLast30Days } from "@/components/date-range-picker";
import { formatPaise } from "@/lib/money";
import { mgToGramsDisplay } from "@/lib/jewelry-calc";
import { downloadXlsx } from "@/lib/xlsx-export";
import { gstRateSummary, paymentModeLabel, registerBills, registerTotals, salesReportSheets } from "@/lib/sales-register";
import { vyaparSaleSheets, type SaleExcelOption } from "@/lib/vyapar-sale-excel";
import { SaleReportOptionsDialog } from "@/components/sale-report-options-dialog";

const PAYMENT_MODE_LABEL: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  cheque: "Cheque",
  bank_transfer: "Bank Transfer",
  old_gold_exchange: "Old Gold / Silver Exchange",
};

const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardHeader className="pb-0">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xl font-semibold tracking-tight tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

/**
 * Sales Report for the accountant (income tax / GST filing): every live bill
 * in the period with party, GSTIN, taxable value, CGST / SGST / IGST, total,
 * received and balance, plus GST rate-wise totals, and one Excel workbook with
 * Summary, Sales Register, Item-wise and GST Rate-wise sheets.
 */
export default function SalesReportPage() {
  const [range, setRange] = useState(defaultLast30Days());
  const report = useQuery(api.reports.getSalesReport, range);
  const lines = useQuery(api.sales.exportLines, { documentType: "sales_invoice", from: range.startDate, to: range.endDate });
  const access = useQuery(api.organizations.getMyAccess);

  const bills = useMemo(() => (lines ? registerBills(lines) : undefined), [lines]);
  const totals = useMemo(() => (bills ? registerTotals(bills) : undefined), [bills]);
  const rates = useMemo(() => (lines ? gstRateSummary(lines) : undefined), [lines]);

  function exportExcel() {
    if (!lines) return;
    downloadXlsx(
      `sales-report-${localDay(range.startDate)}-to-${localDay(range.endDate)}`,
      salesReportSheets(lines, { from: range.startDate, to: range.endDate }, access?.organization?.name),
    );
  }

  function exportVyaparExcel(options: Set<SaleExcelOption>) {
    if (!lines) return;
    downloadXlsx("SaleReport", vyaparSaleSheets(lines, options));
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sales Report</h1>
          <p className="text-sm text-muted-foreground">
            Bill-wise sales register with GST, for your accountant. Deleted bills are left out.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SaleReportOptionsDialog disabled={!lines || lines.length === 0} onGenerate={exportVyaparExcel} />
          <Button variant="outline" size="sm" disabled={!lines || lines.length === 0} onClick={exportExcel}>
            <FileSpreadsheet className="h-4 w-4" />
            GST Workbook (accountant)
          </Button>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {report === undefined || bills === undefined || totals === undefined || rates === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Total Sales" value={formatPaise(totals.totalPaise)} />
            <Stat label="Bills" value={`${totals.bills} (${totals.gstBills} GST)`} />
            <Stat label="Taxable Value" value={formatPaise(totals.taxablePaise)} />
            <Stat label="Total GST" value={formatPaise(totals.taxPaise)} />
            <Stat label="CGST + SGST" value={`${formatPaise(totals.cgstPaise)} + ${formatPaise(totals.sgstPaise)}`} />
            <Stat label="IGST" value={formatPaise(totals.igstPaise)} />
            <Stat label="Received" value={formatPaise(totals.receivedPaise)} />
            <Stat label="Balance Due" value={formatPaise(totals.balancePaise)} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Payment Mode Breakdown</CardTitle>
            </CardHeader>
            <CardContent>
              {report.byPaymentMode.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments recorded in this range.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {report.byPaymentMode.map((p) => (
                    <Badge key={p.mode} variant="secondary" className="font-normal">
                      {PAYMENT_MODE_LABEL[p.mode] ?? p.mode}: {formatPaise(p.amountPaise)}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Sales Register</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {bills.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-12 text-center">
                  <BarChart3 className="h-8 w-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">No sales recorded in this range.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table className="text-xs">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Bill No</TableHead>
                        <TableHead>Party Name</TableHead>
                        <TableHead>GSTIN</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead className="text-right">Net Wt (g)</TableHead>
                        <TableHead className="text-right">Taxable</TableHead>
                        <TableHead className="text-right">CGST</TableHead>
                        <TableHead className="text-right">SGST</TableHead>
                        <TableHead className="text-right">IGST</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                        <TableHead className="text-right">Balance</TableHead>
                        <TableHead>Payment</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {bills.map((b) => (
                        <TableRow key={b.saleId}>
                          <TableCell className="whitespace-nowrap">{new Date(b.createdAt).toLocaleDateString("en-IN")}</TableCell>
                          <TableCell className="font-medium">{b.invoiceNumber}</TableCell>
                          <TableCell>{b.customerName}</TableCell>
                          <TableCell className="font-mono">{b.customerGstin || "—"}</TableCell>
                          <TableCell>{b.isGst ? "GST" : "Non-GST"}</TableCell>
                          <TableCell className="text-right tabular-nums">{mgToGramsDisplay(b.netWeightMg)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatPaise(b.taxablePaise)}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.isGst ? formatPaise(b.cgstPaise) : "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.isGst ? formatPaise(b.sgstPaise) : "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.isGst ? formatPaise(b.igstPaise) : "—"}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">{formatPaise(b.totalPaise)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatPaise(b.receivedPaise)}</TableCell>
                          <TableCell className={`text-right tabular-nums ${b.balancePaise > 0 ? "text-rose-600" : ""}`}>{formatPaise(b.balancePaise)}</TableCell>
                          <TableCell>{paymentModeLabel(b.paymentModes) || "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow className="font-semibold">
                        <TableCell colSpan={5}>Total ({totals.bills} bills)</TableCell>
                        <TableCell className="text-right tabular-nums">{mgToGramsDisplay(totals.netWeightMg)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.taxablePaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.cgstPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.sgstPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.igstPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.totalPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.receivedPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(totals.balancePaise)}</TableCell>
                        <TableCell />
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {rates.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">GST Rate-wise Summary</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>GST %</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Taxable</TableHead>
                      <TableHead className="text-right">CGST</TableHead>
                      <TableHead className="text-right">SGST</TableHead>
                      <TableHead className="text-right">IGST</TableHead>
                      <TableHead className="text-right">Total GST</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rates.map((r) => (
                      <TableRow key={r.rateBasisPoints}>
                        <TableCell>{(r.rateBasisPoints / 100).toFixed(2)}%</TableCell>
                        <TableCell className="text-right">{r.bills}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(r.taxablePaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(r.cgstPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(r.sgstPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(r.igstPaise)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(r.taxPaise)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Daily Breakdown</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {report.byDay.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">No sales recorded in this range.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Invoices</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.byDay.map((d) => (
                      <TableRow key={d.date}>
                        <TableCell>{new Date(d.date).toLocaleDateString("en-IN")}</TableCell>
                        <TableCell>{d.count}</TableCell>
                        <TableCell className="text-right">{formatPaise(d.totalPaise)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
