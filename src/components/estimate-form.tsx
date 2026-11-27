"use client";
import { Switch } from "@/components/ui/switch";
import { billingMode } from "../../convex/lib/companyType";
import { getUserErrorMessage } from "@/lib/user-error";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useStoneFields } from "@/hooks/use-stone-fields";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { gstRateBp } from "@/lib/gst-rate";
import { BillOptionsPanel, DocLinesTable, billOptionsPayload, billTotals, computeDocLine, docLineError, docLinePayload, emptyBillOptions, emptyDocLine, type DocLine } from "@/components/doc-lines-editor";
import { formLabel, formRow, panel, panelHead } from "@/lib/bill-styles";
import type { Id } from "../../convex/_generated/dataModel";
import { PickOrType } from "@/components/pick-or-type";

export function EstimateFormDialog({
  documentType,
  triggerLabel,
  title,
}: {
  documentType: "quotation" | "proforma_invoice" | "sales_order" | "delivery_challan";
  triggerLabel: string;
  title: string;
}) {
  const showStone = useStoneFields();
  const customers = useQuery(api.customers.list);
  const products = useQuery(api.products.list);
  const purities = useQuery(api.metalRates.getCurrent);
  const taxConfigs = useQuery(api.taxConfigurations.list);
  const createEstimate = useMutation(api.sales.createEstimate);
  const createCustomer = useMutation(api.customers.create);
  const access = useQuery(api.organizations.getMyAccess);
  // GST follows the company: always in a GST company, never in a Daily Sales company;
  // a Multipurpose company chooses per document (starts as GST).
  const companyType = access?.organization?.companyType;
  const multipurpose = companyType === "multipurpose";
  const [gstChoice, setGstChoice] = useState(true);
  const isGst = multipurpose ? gstChoice : billingMode(companyType) === "gst";

  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState<Id<"customers"> | "">("");
  const [customerName, setCustomerName] = useState("");
  const [lines, setLines] = useState<DocLine[]>([emptyDocLine()]);
  const [options, setOptions] = useState(emptyBillOptions());
  const gstById = new Map((taxConfigs ?? []).map((t) => [t._id as string, gstRateBp(t, false)]));
  const computed = lines.map((line) => computeDocLine(line, isGst && line.taxConfigurationId ? gstById.get(line.taxConfigurationId) ?? 0 : 0));
  const totals = billTotals(computed, options);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setCustomerId("");
    setCustomerName("");
    setLines([emptyDocLine()]);
    setOptions(emptyBillOptions());
    setError(null);
  }

  async function handleSubmit() {
    setError(null);
    if (!customerId && !customerName.trim()) {
      setError("Pick or type the customer");
      return;
    }
    const items = [];
    for (const [i, line] of lines.entries()) {
      const problem = docLineError(line, computed[i]);
      if (problem) {
        setError(`Row ${i + 1}: ${problem}`);
        return;
      }
      items.push({
        ...docLinePayload(line, computed[i]),
        label: line.itemName.trim() || undefined,
        wastageBasisPoints: computed[i].wastageBasisPoints,
        taxConfigurationId: isGst ? line.taxConfigurationId || undefined : undefined,
      });
    }

    setSubmitting(true);
    try {
      // A typed customer name that isn't saved yet becomes a new party.
      const resolvedCustomerId = customerId || await createCustomer({ name: customerName.trim(), customerType: "cash" });
      await createEstimate({
        documentType,
        customerId: resolvedCustomerId,
        isGst,
        items,
        ...billOptionsPayload(options, totals),
        idempotencyKey: crypto.randomUUID(),
      });
      reset();
      setOpen(false);
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not save."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] w-[96vw] max-w-6xl overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {/* Details, same panel style as New Bill */}
          <section className={panel}>
            <h2 className={panelHead}>Details</h2>
            <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
              <div className={formRow}>
                <Label className={formLabel}>Customer</Label>
                <PickOrType
                  options={customers?.map((c) => ({ id: c._id, name: c.name })) ?? []}
                  value={customerName}
                  onChange={(text, id) => { setCustomerName(text); setCustomerId(id); }}
                  placeholder="Pick or type customer"
                  ariaLabel="Customer"
                  className="h-8 text-sm"
                />
              </div>
              {multipurpose ? (
                <div className="flex items-center gap-2">
                  <Switch checked={isGst} onCheckedChange={setGstChoice} id="estimate-gst" />
                  <Label htmlFor="estimate-gst" className="text-sm">{isGst ? "GST" : "Daily Sales · No GST"}</Label>
                </div>
              ) : (
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${isGst ? "bg-primary/10 text-primary" : "bg-emerald-500/10 text-emerald-600"}`}>
                  {isGst ? "GST" : "Daily Sales · No GST"}
                </span>
              )}
            </div>
          </section>

          {/* Items: the same columns as the New Sale bill */}
          <DocLinesTable
            lines={lines}
            onChange={setLines}
            computed={computed}
            products={products}
            rates={purities}
            showStone={showStone}
            showWastage
            gst={isGst ? { options: (taxConfigs ?? []).map((t) => ({ id: t._id, name: t.name })) } : undefined}
          />
          <BillOptionsPanel options={options} onChange={setOptions} totals={totals} />

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
