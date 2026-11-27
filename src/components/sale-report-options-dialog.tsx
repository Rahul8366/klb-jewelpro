"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SALE_EXCEL_OPTIONS, type SaleExcelOption } from "@/lib/vyapar-sale-excel";

const STORAGE_KEY = "sale-report-excel-options";

function savedOptions(): Set<SaleExcelOption> {
  const fallback = new Set(SALE_EXCEL_OPTIONS.filter((o) => o.defaultOn).map((o) => o.key));
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const keys = raw ? (JSON.parse(raw) as string[]) : null;
    return keys ? new Set(SALE_EXCEL_OPTIONS.map((o) => o.key).filter((k) => keys.includes(k))) : fallback;
  } catch {
    return fallback;
  }
}

/** Vyapar's "Select Report Options": tick the columns, then Generate Report downloads the Excel. */
export function SaleReportOptionsDialog({ disabled, onGenerate }: { disabled?: boolean; onGenerate: (options: Set<SaleExcelOption>) => void }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Set<SaleExcelOption>>(savedOptions);

  const toggle = (key: SaleExcelOption, checked: boolean) =>
    setOptions((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });

  function generate() {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...options]));
    onGenerate(options);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
          Excel Report
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Select Report Options</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 py-2">
          {SALE_EXCEL_OPTIONS.map((o) => (
            <label key={o.key} className="flex cursor-pointer items-center gap-2.5 text-sm">
              <Checkbox checked={options.has(o.key)} onCheckedChange={(v) => toggle(o.key, v === true)} />
              {o.label}
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={generate}>Generate Report</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
