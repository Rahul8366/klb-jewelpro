"use client";

import { useState } from "react";
import { useConvex } from "convex/react";
import { FileSpreadsheet } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/toaster";
import { downloadXlsx } from "@/lib/xlsx-export";
import { saleLinesSheet } from "@/lib/sales-export";
import { getUserErrorMessage } from "@/lib/user-error";

/** "YYYY-MM-DD" (local) → start or end of that day in ms. */
function dayBound(day: string, end: boolean) {
  if (!day) return undefined;
  const [y, m, d] = day.split("-").map(Number);
  return end ? new Date(y, m - 1, d, 23, 59, 59, 999).getTime() : new Date(y, m - 1, d).getTime();
}

/**
 * Item-wise Excel (.xlsx) of the bills on screen: one row per bill line with
 * bill no, customer, item, purity, weights, rate, discount, old deduction and GST.
 */
export function ExportSaleLinesButton({
  saleIds,
  dateFrom,
  dateTo,
  filename = "sales-item-wise",
  sheetName = "Sale Invoices",
  documentType = "sales_invoice",
}: {
  /** The bills to export: the filtered list, or the ticked ones. */
  saleIds: string[];
  dateFrom: string;
  dateTo: string;
  filename?: string;
  sheetName?: string;
  documentType?: "sales_invoice" | "sales_return" | "credit_note";
}) {
  const convex = useConvex();
  const [busy, setBusy] = useState(false);

  async function exportNow() {
    setBusy(true);
    try {
      const lines = await convex.query(api.sales.exportLines, {
        documentType,
        from: dayBound(dateFrom, false),
        to: dayBound(dateTo, true),
      });
      const wanted = new Set(saleIds);
      const rows = lines.filter((line) => wanted.has(line.saleId));
      if (!rows.length) {
        toast.error("No bill lines to export.");
        return;
      }
      const range = dateFrom || dateTo ? `-${dateFrom || "start"}-to-${dateTo || "today"}` : "";
      downloadXlsx(`${filename}${range}`, [saleLinesSheet(sheetName, rows)]);
    } catch (error) {
      toast.error(getUserErrorMessage(error, "Could not prepare the Excel file."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" variant="outline" size="sm" disabled={busy || saleIds.length === 0} onClick={() => void exportNow()}>
      <FileSpreadsheet className="h-4 w-4" />
      {busy ? "Preparing…" : "Excel (item-wise)"}
    </Button>
  );
}
