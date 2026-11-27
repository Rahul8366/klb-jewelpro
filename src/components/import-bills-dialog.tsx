"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { billingMode, hasItemStock } from "../../convex/lib/companyType";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadXlsx } from "@/lib/xlsx-export";
import {
  billPayments,
  importKey,
  matchPurity,
  oldGoldArgs,
  oldGoldValuePaise,
  parseBillWorkbook,
  purchaseItemArgs,
  purchaseTotalPaise,
  readBillFile,
  saleItemArgs,
  saleTotalPaise,
  templateSheets,
  type BillKind,
  type Metal,
  type ParsedBill,
  type ParsedLine,
} from "@/lib/bill-import";
import { gstRateBp, isInterState } from "@/lib/gst-rate";
import { formatPaise } from "@/lib/money";
import { getUserErrorMessage } from "@/lib/user-error";

type Status = { state: "ready" | "error" | "done" | "skipped" | "failed"; message?: string };

/** A bill with every name in it matched to the company's boxes, purities, items and party. */
type Resolved = {
  bill: ParsedBill;
  errors: string[];
  isGst: boolean;
  totalPaise: number;
  party?: { _id: string; state?: string };
  /** Sales: the purity the old gold was matched to. */
  oldGoldPurity?: Doc<"metalPurities">;
  lines: Array<{ line: ParsedLine; box?: Doc<"boxes">; purity?: Doc<"metalPurities">; product?: Doc<"products">; metal?: Metal }>;
};

const norm = (s: string) => s.trim().toLowerCase();
const phoneKey = (s: string) => s.replace(/\D/g, "").slice(-10);

/**
 * "Import bills" for the Sales or Purchase invoice list: download the Excel
 * template, fill many bills at once, upload it. Each bill is booked through
 * the same `sales.create` / `purchases.create` as the bill screen, so stock,
 * party balances, numbering and every check behave exactly as for a typed bill.
 */
export function ImportBillsDialog({ kind }: { kind: BillKind }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [bills, setBills] = useState<ParsedBill[] | null>(null);
  const [fileError, setFileError] = useState("");
  const [fileNote, setFileNote] = useState("");
  const [keepNumbers, setKeepNumbers] = useState(true);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [importing, setImporting] = useState(false);
  const [finished, setFinished] = useState(false);

  const live = open ? {} : "skip";
  const access = useQuery(api.organizations.getMyAccess, open ? {} : "skip");
  const boxes = useQuery(api.boxes.list, live);
  const purities = useQuery(api.metalPurities.list, live);
  const products = useQuery(api.products.list, live);
  const taxConfigs = useQuery(api.taxConfigurations.list, open && kind === "sale" ? {} : "skip");
  const customers = useQuery(api.customers.list, open && kind === "sale" ? {} : "skip");
  const suppliers = useQuery(api.suppliers.list, open && kind === "purchase" ? {} : "skip");
  const createSale = useMutation(api.sales.create);
  const createPurchase = useMutation(api.purchases.create);
  const createCustomer = useMutation(api.customers.create);
  const createSupplier = useMutation(api.suppliers.create);
  const createProduct = useMutation(api.products.create);
  const createTaxConfig = useMutation(api.taxConfigurations.create);

  const companyType = access?.organization?.companyType;
  const shopState = access?.organization?.state;
  const parties = kind === "sale" ? customers : suppliers;
  const loaded = !!access && !!boxes && !!purities && !!products && !!parties && (kind === "purchase" || !!taxConfigs);

  const resolved = useMemo<Resolved[] | null>(() => {
    if (!bills || !loaded) return null;
    const mode = billingMode(companyType);
    const itemStock = hasItemStock(companyType);
    const activePurities = purities!.filter((p) => p.isActive);
    const activeProducts = products!.filter((p) => p.isActive);
    const productFor = (name: string) => activeProducts.find((p) => norm(p.name) === norm(name)) ?? activeProducts.find((p) => p.sku && norm(p.sku) === norm(name));
    const seenNumbers = new Set<string>();
    return bills.map((bill) => {
      const errors = [...bill.errors];
      let isGst = false;
      if (kind === "sale") {
        if (mode === "gst") {
          if (bill.gstBill === false) errors.push(`Bill ${bill.billNo}: this is a GST company, so every bill is a GST bill.`);
          isGst = true;
        } else if (mode === "daily") {
          if (bill.gstBill === true) errors.push(`Bill ${bill.billNo}: a Retail company cannot make GST bills.`);
        } else isGst = bill.gstBill ?? true;
        if (keepNumbers && bill.billNo && !bill.billNo.startsWith("(")) {
          if (!/^\d+$/.test(bill.billNo.replace(/^GST-/i, ""))) errors.push(`Bill ${bill.billNo}: to keep the bill number it must be digits only (or untick "Use the Bill No").`);
          if (seenNumbers.has(bill.billNo)) errors.push(`Bill ${bill.billNo} appears twice.`);
          seenNumbers.add(bill.billNo);
        }
      } else isGst = itemStock;
      const party = (() => {
        const phone = phoneKey(bill.partyPhone);
        return (phone && parties!.find((p) => p.phone && phoneKey(p.phone) === phone)) || parties!.find((p) => norm(p.name) === norm(bill.partyName));
      })();
      const lines = bill.lines.map((line) => {
        const say = (m: string) => errors.push(`Row ${line.row}: ${m}`);
        let box: Doc<"boxes"> | undefined;
        if (line.box) {
          box = boxes!.find((b) => String(b.boxNumber) === line.box.replace(/^box\s*/i, "") || (b.label && norm(b.label) === norm(line.box)));
          if (!box) say(`Box ${line.box} not found.`);
        } else if (!itemStock) say("Box No is required in a Retail company.");
        let metal = line.metal;
        const purity = line.purity ? matchPurity(activePurities, line.purity, metal ?? box?.metal) : undefined;
        if (line.purity && !purity) say(`Purity "${line.purity}" not found under Settings → Purities.`);
        metal ??= purity?.metal ?? box?.metal;
        if (box?.metal && metal && box.metal !== metal) say(`Box ${box.boxNumber} holds ${box.metal === "gold" ? "Gold" : "Silver"}.`);
        const product = productFor(line.item);
        if (kind === "sale" && !box && itemStock && !product) say(`"${line.item}" is not in the Item List. Loose GST lines must use an existing item (or give a Box No).`);
        if (kind === "sale" && !box && line.pieces < 1) say("Qty must be 1 or more.");
        // No purity typed: the usual one for the metal (22K gold), as on the bill screen.
        const fallbackPurity =
          purity ??
          (product?.metalPurityId ? activePurities.find((p) => p._id === product.metalPurityId) : undefined) ??
          (metal ? activePurities.filter((p) => p.metal === metal).find((p) => metal === "gold" && p.label.includes("22")) ?? activePurities.find((p) => p.metal === metal) : undefined);
        return { line, box, purity: fallbackPurity, product, metal: metal ?? fallbackPurity?.metal };
      });
      const interState = isInterState(party?.state, shopState);
      const lineGstBp = (line: ParsedLine) => {
        if (!isGst) return 0;
        if (line.gstBasisPoints !== undefined) return line.gstBasisPoints;
        return taxConfigs?.[0] ? gstRateBp(taxConfigs[0], interState) : 0;
      };
      const totalPaise = kind === "sale" ? saleTotalPaise(bill.lines, lineGstBp) : purchaseTotalPaise(bill.lines, isGst ? bill.gstBasisPoints ?? 0 : 0);
      // Old gold: purity matched like the items (blank = 22K gold); its value counts as paid.
      let oldGoldPurity: Doc<"metalPurities"> | undefined;
      const oldGoldPaise = oldGoldValuePaise(bill);
      if (bill.oldGold) {
        oldGoldPurity = bill.oldGold.purity
          ? matchPurity(activePurities, bill.oldGold.purity)
          : activePurities.filter((p) => p.metal === "gold").find((p) => p.label.includes("22")) ?? activePurities.find((p) => p.metal === "gold");
        if (!oldGoldPurity) errors.push(`Bill ${bill.billNo}: Old Gold Purity "${bill.oldGold.purity || "22K"}" not found under Settings → Purities.`);
        if (oldGoldPaise > totalPaise) errors.push(`Bill ${bill.billNo}: the old gold (${formatPaise(oldGoldPaise)}) is worth more than the bill ${formatPaise(totalPaise)}.`);
      }
      if (bill.amountPaidPaise !== undefined && bill.amountPaidPaise + oldGoldPaise > totalPaise) {
        errors.push(`Bill ${bill.billNo}: Amount Paid${oldGoldPaise ? ` plus the old gold (${formatPaise(oldGoldPaise)})` : ""} is more than the bill total ${formatPaise(totalPaise)}.`);
      }
      return { bill, errors, isGst, totalPaise, party: party ? { _id: party._id, state: party.state } : undefined, lines, oldGoldPurity };
    });
  }, [bills, loaded, companyType, shopState, purities, products, boxes, parties, taxConfigs, kind, keepNumbers]);

  function reset() {
    setBills(null);
    setFileName("");
    setFileError("");
    setFileNote("");
    setStatuses({});
    setFinished(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function chooseFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    reset();
    setFileName(file.name);
    try {
      const sheets = await readBillFile(file, kind);
      const parsed = parseBillWorkbook(kind, sheets);
      if (parsed.error) setFileError(parsed.error);
      else {
        setBills(parsed.bills);
        const notes: string[] = [];
        if (sheets.length > 1) notes.push(`Read from the ${parsed.sheetsRead.map((n) => `"${n}"`).join(" and ")} sheet${parsed.sheetsRead.length > 1 ? "s" : ""}.`);
        if (parsed.skippedExampleRows) notes.push(`${parsed.skippedExampleRows} sample row(s) from the template were skipped.`);
        setFileNote(notes.join(" "));
      }
    } catch (err) {
      setFileError(getUserErrorMessage(err, "Could not read this file. Save it as Excel (.xlsx) and try again."));
    }
  }

  async function runImport() {
    if (!resolved) return;
    setImporting(true);
    const createdParties = new Map<string, Id<"customers"> | Id<"suppliers">>();
    const createdProducts = new Map<string, Id<"products">>();
    const createdTax = new Map<number, Id<"taxConfigurations">>();
    for (const r of resolved) {
      if (r.errors.length) continue;
      const key = r.bill.billNo;
      try {
        // The party: matched, made earlier in this import, or added now.
        const partyKey = phoneKey(r.bill.partyPhone) || norm(r.bill.partyName);
        let partyId = (r.party?._id as string | undefined) ?? createdParties.get(partyKey);
        if (!partyId) {
          partyId =
            kind === "sale"
              ? await createCustomer({ name: r.bill.partyName, phone: r.bill.partyPhone || undefined, customerType: "cash" })
              : await createSupplier({ name: r.bill.partyName, phone: r.bill.partyPhone || undefined });
          createdParties.set(partyKey, partyId as Id<"customers">);
        }
        const { paid, payments } = billPayments(r.bill, r.totalPaise);
        const idempotencyKey = importKey(kind, r.bill);

        if (kind === "sale") {
          const interState = isInterState(r.party?.state, shopState);
          const items = [];
          for (const { line, box, purity, product, metal } of r.lines) {
            let taxConfigurationId: Id<"taxConfigurations"> | undefined;
            if (r.isGst) {
              if (line.gstBasisPoints === undefined) taxConfigurationId = taxConfigs?.[0]?._id;
              else if (line.gstBasisPoints > 0) {
                const bp = line.gstBasisPoints;
                taxConfigurationId = taxConfigs?.find((t) => gstRateBp(t, interState) === bp)?._id ?? createdTax.get(bp);
                if (!taxConfigurationId) {
                  const half = Math.floor(bp / 2);
                  taxConfigurationId = await createTaxConfig({ name: `GST ${bp / 100}%`, cgstBasisPoints: half, sgstBasisPoints: bp - half, igstBasisPoints: bp });
                  createdTax.set(bp, taxConfigurationId);
                }
              }
            }
            items.push(saleItemArgs(line, { boxId: box?._id, productId: product?._id, metalPurityId: purity?._id, metal, taxConfigurationId }));
          }
          const result = await createSale({
            invoiceNumber: keepNumbers ? r.bill.billNo.replace(/^GST-/i, "").padStart(4, "0") : undefined,
            customerId: partyId as Id<"customers">,
            isGst: r.isGst,
            items,
            discountMode: "none",
            discountValue: 0,
            payments,
            oldGoldExchange: oldGoldArgs(r.bill, r.oldGoldPurity?._id),
            billDate: r.bill.billDate,
            idempotencyKey,
          });
          setStatuses((s) => ({ ...s, [key]: result.duplicate ? { state: "skipped", message: "Already imported" } : { state: "done", message: "Booked" } }));
        } else {
          const items = [];
          for (const { line, box, purity, product, metal } of r.lines) {
            const nameKey = norm(line.item);
            let productId = product?._id ?? createdProducts.get(nameKey);
            if (!productId) {
              productId = await createProduct({ name: line.item, unit: "piece", itemType: "product", metalPurityId: purity?._id, defaultBoxId: box?._id });
              createdProducts.set(nameKey, productId);
            }
            items.push(purchaseItemArgs(line, { productId, boxId: box?._id, metalPurityId: purity?._id, metal }));
          }
          const result = await createPurchase({
            supplierId: partyId as Id<"suppliers">,
            items,
            gstBasisPoints: r.isGst ? r.bill.gstBasisPoints ?? 0 : 0,
            amountPaidPaise: paid,
            payments,
            roundOff: true,
            supplierBillNumber: r.bill.billNo,
            billDate: r.bill.billDate,
            idempotencyKey,
          });
          setStatuses((s) => ({ ...s, [key]: result.duplicate ? { state: "skipped", message: "Already imported" } : { state: "done", message: "Booked" } }));
        }
      } catch (err) {
        let message = getUserErrorMessage(err, "Could not save this bill.");
        if (kind === "sale" && keepNumbers && /already exists/i.test(message)) message += ` A bill ${r.bill.billNo} is already in the app: untick "Use the Bill No" to number the imported bills automatically, or change the Bill No in the sheet.`;
        setStatuses((s) => ({ ...s, [key]: { state: "failed", message } }));
      }
    }
    setImporting(false);
    setFinished(true);
  }

  const ready = resolved?.filter((r) => r.errors.length === 0) ?? [];
  const withErrors = resolved?.filter((r) => r.errors.length > 0) ?? [];
  const counts = Object.values(statuses).reduce((acc, s) => ({ ...acc, [s.state]: (acc[s.state] ?? 0) + 1 }), {} as Record<string, number>);
  const label = kind === "sale" ? "Sales" : "Purchase";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (importing) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileSpreadsheet className="h-4 w-4" />
          Import Bills
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Import {label} Bills from Excel</DialogTitle>
          <DialogDescription>
            Download the template, fill one row per item (same Bill No for items of one bill), then upload it. Every bill is saved exactly like a bill typed on the {label} screen, with stock and party balances updated.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => downloadXlsx(`${kind === "sale" ? "sales" : "purchase"}-bills-template.xlsx`, templateSheets(kind))}>
              <Download className="h-4 w-4" />
              Download Excel template
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={chooseFile} className="hidden" />
            <Button type="button" size="sm" disabled={importing} onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" />
              {fileName || "Upload filled file"}
            </Button>
          </div>

          {kind === "sale" && bills && !finished && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={keepNumbers} onCheckedChange={(c) => setKeepNumbers(c === true)} disabled={importing} />
              Use the Bill No from the sheet as the invoice number (untick to number them automatically)
            </label>
          )}
          {kind === "purchase" && bills && !finished && (
            <p className="text-xs text-muted-foreground">Purchase bills are numbered automatically; the sheet&apos;s Bill No is saved as the supplier&apos;s bill number.</p>
          )}

          {fileNote && <p className="text-xs text-muted-foreground">{fileNote}</p>}
          {fileError && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{fileError}</p>}
          {bills && !resolved && <p className="text-sm text-muted-foreground">Checking the bills…</p>}

          {resolved && (
            <>
              <p className="text-sm">
                {resolved.length} bill(s) in {fileName}: <span className="font-medium text-emerald-600">{ready.length} ready</span>
                {withErrors.length > 0 && <span className="text-destructive"> · {withErrors.length} with problems (fix them in the sheet and upload again)</span>}
                {finished && (
                  <span className="block text-muted-foreground">
                    Done: {counts.done ?? 0} booked{counts.skipped ? ` · ${counts.skipped} already imported earlier` : ""}{counts.failed ? ` · ${counts.failed} failed` : ""}.
                  </span>
                )}
              </p>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Bill No</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>{kind === "sale" ? "Customer" : "Supplier"}</TableHead>
                      <TableHead className="text-right">Items</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {resolved.map((r) => {
                      const status = statuses[r.bill.billNo];
                      const problems = r.errors.length ? r.errors : status?.state === "failed" ? [status.message ?? ""] : [];
                      return (
                        <TableRow key={r.bill.billNo} className="align-top">
                          <TableCell className="font-mono">{r.bill.billNo}</TableCell>
                          <TableCell>{r.bill.billDate ? new Date(r.bill.billDate).toLocaleDateString("en-IN") : "—"}</TableCell>
                          <TableCell>
                            {r.bill.partyName || "—"}
                            {r.bill.partyName && !r.party && <span className="block text-[11px] text-muted-foreground">new {kind === "sale" ? "customer" : "supplier"}</span>}
                          </TableCell>
                          <TableCell className="text-right">{r.bill.lines.length}</TableCell>
                          <TableCell className="text-right font-mono">{formatPaise(r.totalPaise)}</TableCell>
                          <TableCell className="max-w-[22rem] whitespace-normal text-xs">
                            {problems.length ? (
                              <ul className="text-destructive">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                            ) : status ? (
                              <span className={status.state === "done" ? "text-emerald-600" : "text-muted-foreground"}>{status.message}</span>
                            ) : (
                              <span className="text-emerald-600">Ready{r.isGst && kind === "sale" ? " · GST" : ""}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          {finished ? (
            <Button onClick={() => { setOpen(false); reset(); }}>Done</Button>
          ) : (
            <Button onClick={runImport} disabled={!resolved || ready.length === 0 || importing}>
              {importing ? `Importing… (${Object.keys(statuses).length}/${ready.length})` : `Import ${ready.length} bill(s)`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
