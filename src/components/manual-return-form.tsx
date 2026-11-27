"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PickOrType } from "@/components/pick-or-type";
import { getUserErrorMessage } from "@/lib/user-error";
import { formLabel, formRow, panel, panelHead } from "@/lib/bill-styles";
import { useStoneFields } from "@/hooks/use-stone-fields";
import { billingMode } from "../../convex/lib/companyType";
import type { Id } from "../../convex/_generated/dataModel";
import {
  BillOptionsPanel,
  DocLinesTable,
  billOptionsPayload,
  billTotals,
  computeDocLine,
  docLineError,
  emptyBillOptions,
  emptyDocLine,
  type DocLine,
} from "@/components/doc-lines-editor";

/**
 * A return with no invoice: pick or type the party and the items, with the
 * same columns and options as the New Sale bill, and the box. Sale return: the
 * items go back into the box and the total comes off the customer's balance.
 * Purchase return: the items come out of the box and the total comes off what
 * the shop owes the supplier.
 */
export function ManualReturnDialog({ kind, documentType = "sales_return" }: { kind: "sale" | "purchase"; documentType?: "sales_return" | "credit_note" }) {
  const sale = kind === "sale";
  const showStone = useStoneFields();
  const customers = useQuery(api.customers.list, sale ? {} : "skip");
  const suppliers = useQuery(api.suppliers.list, sale ? "skip" : {});
  const products = useQuery(api.products.list);
  const purities = useQuery(api.metalRates.getCurrent);
  const boxes = useQuery(api.boxes.list);
  const access = useQuery(api.organizations.getMyAccess);
  const createCustomer = useMutation(api.customers.create);
  const createSupplier = useMutation(api.suppliers.create);
  const createSaleReturn = useMutation(api.sales.createManualReturn);
  const createPurchaseReturn = useMutation(api.purchases.createManualPurchaseReturn);
  // GST companies also keep loose item stock (not in a box).
  const looseStock = billingMode(access?.organization?.companyType) !== "daily";

  const [open, setOpen] = useState(false);
  const [partyId, setPartyId] = useState("");
  const [partyName, setPartyName] = useState("");
  const [lines, setLines] = useState<DocLine[]>([emptyDocLine()]);
  const [options, setOptions] = useState(emptyBillOptions());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parties = (sale ? customers : suppliers)?.map((p) => ({ id: p._id as string, name: p.name })) ?? [];
  const computed = lines.map((line) => computeDocLine(line));
  const totals = billTotals(computed, options, { floorAtZero: true });

  function reset() {
    setPartyId("");
    setPartyName("");
    setLines([emptyDocLine()]);
    setOptions(emptyBillOptions());
    setError(null);
  }

  async function handleSubmit() {
    setError(null);
    if (!partyId && !partyName.trim()) return setError(`Pick or type the ${sale ? "customer" : "supplier"}.`);
    const items = [];
    for (const [i, line] of lines.entries()) {
      const c = computed[i];
      const problem = docLineError(line, c);
      if (problem) return setError(`Row ${i + 1}: ${problem}`);
      if (!line.boxId) return setError(`Row ${i + 1}: choose the box.`);
      items.push({
        productId: line.productId || undefined,
        label: line.itemName.trim() || undefined,
        description: line.description.trim() || undefined,
        metal: line.metal || undefined,
        metalPurityId: line.metalPurityId || undefined,
        grossWeightMg: c.grossWeightMg,
        netWeightMg: c.netWeightMg,
        pieces: c.pieces,
        amountPaise: c.lineTotalPaise,
        ratePerGramPaise: c.ratePerGramPaise || undefined,
        unitPricePaise: c.unitPricePaise || undefined,
        makingChargeMode: line.makingMode,
        makingChargeValue: c.makingValue,
        lineDiscountPaise: c.lineDiscountPaise || undefined,
        boxId: line.boxId === "loose" ? undefined : (line.boxId as Id<"boxes">),
      });
    }
    const bill = billOptionsPayload(options, totals);
    setSubmitting(true);
    try {
      if (sale) {
        const customerId = (partyId as Id<"customers">) || await createCustomer({ name: partyName.trim(), customerType: "cash" });
        await createSaleReturn({ documentType, customerId, items, ...bill, idempotencyKey: crypto.randomUUID() });
      } else {
        const supplierId = (partyId as Id<"suppliers">) || await createSupplier({ name: partyName.trim() });
        await createPurchaseReturn({ supplierId, items, ...bill, idempotencyKey: crypto.randomUUID() });
      }
      reset();
      setOpen(false);
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not save."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <PenLine className="h-4 w-4" />
          Return without invoice
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] w-[96vw] max-w-7xl overflow-y-auto sm:max-w-7xl">
        <DialogHeader>
          <DialogTitle>{sale ? "Items coming back from a customer (no invoice)" : "Items going back to a supplier (no invoice)"}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <section className={panel}>
            <h2 className={panelHead}>Details</h2>
            <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
              <div className={formRow}>
                <Label className={formLabel}>{sale ? "Customer" : "Supplier"}</Label>
                <PickOrType
                  options={parties}
                  value={partyName}
                  onChange={(text, id) => { setPartyName(text); setPartyId(id); }}
                  placeholder={`Pick or type ${sale ? "customer" : "supplier"}`}
                  ariaLabel={sale ? "Customer" : "Supplier"}
                  className="h-8 text-sm"
                />
              </div>
              <p className="self-center text-xs text-muted-foreground">
                {sale
                  ? "The items go back into the box you choose; the total comes off the customer's balance."
                  : "The items come out of the box you choose; the total comes off what you owe the supplier."}
              </p>
            </div>
          </section>

          <DocLinesTable
            lines={lines}
            onChange={setLines}
            computed={computed}
            products={products}
            rates={purities}
            showStone={showStone}
            extra={{
              header: sale ? "Into box" : "From box",
              render: (line, i, update) => (
                <select aria-label={`Row ${i + 1} box`} className="h-8 w-full min-w-0 rounded-md border bg-background px-1 text-xs" value={line.boxId} onChange={(e) => update({ boxId: e.target.value })}>
                  <option value="">Choose box</option>
                  {looseStock && <option value="loose">Item stock (no box)</option>}
                  {boxes?.filter((b) => b.isActive && (!line.metal || !b.metal || b.metal === line.metal)).map((b) => (
                    <option key={b._id} value={b._id}>Box {b.boxNumber}{b.label ? ` · ${b.label}` : ""}{b.metal ? ` · ${b.metal === "gold" ? "Gold" : "Silver"}` : ""}</option>
                  ))}
                </select>
              ),
            }}
          />
          <BillOptionsPanel options={options} onChange={setOptions} totals={totals} />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={submitting}>{submitting ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
