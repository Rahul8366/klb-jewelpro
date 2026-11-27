"use client";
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
import type { Id } from "../../convex/_generated/dataModel";
import { PickOrType } from "@/components/pick-or-type";
import { formLabel, formRow, panel, panelHead } from "@/lib/bill-styles";
import {
  BillOptionsPanel,
  DocLinesTable,
  billOptionsPayload,
  billTotals,
  computeDocLine,
  docLineError,
  docLineFromSaved,
  docLinePayload,
  emptyBillOptions,
  emptyDocLine,
  type BillOptions,
  type DocLine,
} from "@/components/doc-lines-editor";

type DraftState = {
  key: string;
  supplierId: Id<"suppliers"> | "";
  /** Supplier name: a saved party, or typed in (saved as a new party on save). */
  supplierName: string;
  lines: DocLine[];
  options: BillOptions;
};

export function PurchaseOrderFormDialog({
  purchaseId,
  onClose,
}: {
  purchaseId?: Id<"purchases">;
  onClose?: () => void;
}) {
  const showStone = useStoneFields();
  const suppliers = useQuery(api.suppliers.list);
  const products = useQuery(api.products.list);
  const purities = useQuery(api.metalRates.getCurrent);
  const purchaseData = useQuery(api.purchases.getForEdit, purchaseId ? { purchaseId } : "skip");
  const createPurchaseOrder = useMutation(api.purchases.createPurchaseOrder);
  const updatePurchaseOrder = useMutation(api.purchases.updatePurchaseOrder);
  const createSupplier = useMutation(api.suppliers.create);

  const [open, setOpen] = useState(Boolean(purchaseId));
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draftKey = purchaseId ?? "new";
  const saved = purchaseData?.purchase;
  const initialDraft: DraftState = {
    key: draftKey,
    supplierId: saved?.supplierId ?? "",
    supplierName: suppliers?.find((row) => row._id === saved?.supplierId)?.name ?? "",
    lines: purchaseData
      ? purchaseData.items.map((item) => docLineFromSaved(item, products?.find((row) => row._id === item.productId)?.name ?? item.label))
      : [emptyDocLine()],
    options: {
      ...emptyBillOptions(),
      ...(saved?.discountPaise ? { discountMode: "fixed" as const, discountValue: (saved.discountPaise / 100).toFixed(2) } : {}),
      oldItemRupees: saved?.oldItemDeductionPaise ? (saved.oldItemDeductionPaise / 100).toFixed(2) : "",
      oldItemNote: saved?.oldItemDeductionNote ?? "",
    },
  };
  const form = draft?.key === draftKey ? draft : initialDraft;
  const computed = form.lines.map((line) => computeDocLine(line));
  const totals = billTotals(computed, form.options);

  function updateDraft(patch: Partial<Omit<DraftState, "key">>) {
    setDraft((previous) => ({
      ...(previous?.key === draftKey ? previous : initialDraft),
      ...patch,
      key: draftKey,
    }));
  }

  function reset() {
    setDraft({ key: draftKey, supplierId: "", supplierName: "", lines: [emptyDocLine()], options: emptyBillOptions() });
    setError(null);
  }

  async function handleSubmit() {
    setError(null);
    if (!form.supplierId && !form.supplierName.trim()) {
      setError("Pick or type the supplier");
      return;
    }
    const items = [];
    for (const [i, line] of form.lines.entries()) {
      const problem = docLineError(line, computed[i]);
      if (problem) {
        setError(`Row ${i + 1}: ${problem}`);
        return;
      }
      items.push({ ...docLinePayload(line, computed[i]), label: line.itemName.trim() });
    }
    const bill = billOptionsPayload(form.options, totals);

    setSubmitting(true);
    try {
      // A typed supplier name that isn't saved yet becomes a new party.
      const supplierId = form.supplierId || await createSupplier({ name: form.supplierName.trim() });
      if (purchaseId) {
        await updatePurchaseOrder({ purchaseId, supplierId, items, ...bill });
        onClose?.();
      } else {
        await createPurchaseOrder({ supplierId, items, ...bill, idempotencyKey: crypto.randomUUID() });
        reset();
        setOpen(false);
      }
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not save."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={purchaseId ? true : open}
      onOpenChange={(next) => {
        if (purchaseId) {
          if (!next) onClose?.();
          return;
        }
        setOpen(next);
        if (!next) reset();
      }}
    >
      {!purchaseId && (
        <DialogTrigger asChild>
          <Button>
            <Plus className="h-4 w-4" />
            New Purchase Order
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[90vh] w-[96vw] max-w-7xl overflow-y-auto sm:max-w-7xl">
        <DialogHeader>
          <DialogTitle>{purchaseId ? "Edit purchase order" : "Create a purchase order"}</DialogTitle>
        </DialogHeader>
        {purchaseId && purchaseData === undefined ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading purchase order…</p>
        ) : <div className="flex flex-col gap-3">
          <section className={panel}>
            <h2 className={panelHead}>Details</h2>
            <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
              <div className={formRow}>
                <Label className={formLabel}>Supplier</Label>
                <PickOrType
                  options={suppliers?.map((row) => ({ id: row._id, name: row.name })) ?? []}
                  value={form.supplierName}
                  onChange={(text, id) => updateDraft({ supplierName: text, supplierId: id })}
                  placeholder="Pick or type supplier"
                  ariaLabel="Supplier"
                  className="h-8 text-sm"
                />
              </div>
            </div>
          </section>

          {/* Items: the same columns as the New Sale bill */}
          <DocLinesTable
            lines={form.lines}
            onChange={(lines) => updateDraft({ lines })}
            computed={computed}
            products={products}
            rates={purities}
            showStone={showStone}
          />
          <BillOptionsPanel options={form.options} onChange={(options) => updateDraft({ options })} totals={totals} />

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>}
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={submitting || Boolean(purchaseId && !purchaseData)}>
            {submitting ? "Saving…" : purchaseId ? "Save changes" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
