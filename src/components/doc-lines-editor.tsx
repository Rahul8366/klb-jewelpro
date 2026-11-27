"use client";

/**
 * The New Sale bill's item table and bill options, for the other documents:
 * sale orders, delivery challans, quotations, purchase orders and returns
 * without an invoice. Columns: Item, Category, Description, Purity, Qty,
 * Gross / (Stone) / Net weight, Rate, Price / pc, Making (₹, ₹/g, %),
 * Discount, (Wastage, GST, Box), Total. Bill options: discount (% or ₹) and
 * old-item deduction. The server prices every line again on save.
 */
import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PickOrType } from "@/components/pick-or-type";
import { basisPointsOf, computeSaleLine, gramsToMg, makingChargeFor, metalValuePaise, mgToGramsDisplay, type MakingChargeMode } from "@/lib/jewelry-calc";
import { formatPaise, percentToBasisPoints, rupeesToPaise } from "@/lib/money";
import { itemHead, itemRow, itemTable, panel, tblInput, tdCls, thCls } from "@/lib/bill-styles";
import type { Doc, Id } from "../../convex/_generated/dataModel";

type Metal = "gold" | "silver";

export type DocLine = {
  productId: Id<"products"> | "";
  /** Item name: a saved item, or typed in (added to the Item List on save). */
  itemName: string;
  metal: Metal | "";
  description: string;
  metalPurityId: Id<"metalPurities"> | "";
  piecesText: string;
  grossGrams: string;
  stoneGrams: string;
  netGrams: string;
  ratePerGramRupees: string;
  unitPriceRupees: string;
  makingMode: MakingChargeMode;
  makingValue: string;
  discountRupees: string;
  wastagePercent: string;
  stoneChargeRupees: string;
  taxConfigurationId: Id<"taxConfigurations"> | "";
  /** Returns only: the box the item goes into / comes out of; "loose" = GST item stock. */
  boxId: string;
};

export function emptyDocLine(): DocLine {
  return {
    productId: "", itemName: "", metal: "", description: "", metalPurityId: "", piecesText: "1",
    grossGrams: "", stoneGrams: "", netGrams: "", ratePerGramRupees: "", unitPriceRupees: "",
    makingMode: "fixed", makingValue: "", discountRupees: "", wastagePercent: "", stoneChargeRupees: "",
    taxConfigurationId: "", boxId: "",
  };
}

const paise = (text: string) => rupeesToPaise(text || "0") ?? 0;
const MAKING_MODES: { value: MakingChargeMode; label: string }[] = [
  { value: "fixed", label: "₹" },
  { value: "per_gram", label: "₹/g" },
  { value: "percent", label: "%" },
];

/** A saved line (sale or purchase item) back into an editable row. */
export function docLineFromSaved(
  item: {
    productId: Id<"products">; label?: string; metal?: Metal; metalPurityId?: Id<"metalPurities">; pieces?: number;
    grossWeightMg: number; stoneWeightMg: number; netWeightMg: number; ratePerGramPaise: number; unitPricePaise?: number;
    makingChargePaise: number; makingChargeMode?: MakingChargeMode; makingChargeValue?: number; lineDiscountPaise?: number; stoneChargePaise: number;
  },
  productName: string,
): DocLine {
  const mode = item.makingChargeMode ?? "fixed";
  const units = item.makingChargeMode ? item.makingChargeValue ?? 0 : item.makingChargePaise;
  const rupees = (p: number | undefined) => (p ? (p / 100).toFixed(2) : "");
  return {
    ...emptyDocLine(),
    productId: item.productId,
    itemName: productName,
    metal: item.metal ?? "",
    description: item.label && item.label !== productName ? item.label : "",
    metalPurityId: item.metalPurityId ?? "",
    piecesText: String(item.pieces ?? 1),
    grossGrams: item.grossWeightMg ? mgToGramsDisplay(item.grossWeightMg) : "",
    stoneGrams: item.stoneWeightMg ? mgToGramsDisplay(item.stoneWeightMg) : "",
    netGrams: item.netWeightMg ? mgToGramsDisplay(item.netWeightMg) : "",
    ratePerGramRupees: rupees(item.ratePerGramPaise),
    unitPriceRupees: rupees(item.unitPricePaise),
    makingMode: mode,
    makingValue: units ? (mode === "percent" ? (units / 100).toString() : (units / 100).toFixed(2)) : "",
    discountRupees: rupees(item.lineDiscountPaise),
    stoneChargeRupees: rupees(item.stoneChargePaise),
  };
}

export type ComputedDocLine = ReturnType<typeof computeDocLine>;

/** Prices one row the same way the server does. */
export function computeDocLine(line: DocLine, gstBasisPoints = 0) {
  const pieces = Math.max(0, Math.round(Number(line.piecesText || "0")) || 0);
  const grossWeightMg = gramsToMg(line.grossGrams || "0");
  const netTyped = line.netGrams.trim() !== "";
  const netWeightMg = netTyped ? Math.min(gramsToMg(line.netGrams), grossWeightMg) : Math.max(0, grossWeightMg - gramsToMg(line.stoneGrams || "0"));
  const stoneWeightMg = grossWeightMg - netWeightMg;
  const ratePerGramPaise = paise(line.ratePerGramRupees);
  const unitPricePaise = paise(line.unitPriceRupees);
  const makingValue = line.makingMode === "percent" ? percentToBasisPoints(line.makingValue || "0") ?? 0 : paise(line.makingValue);
  const metalValue = unitPricePaise > 0 ? unitPricePaise * pieces : metalValuePaise(netWeightMg, ratePerGramPaise);
  const makingChargePaise = makingChargeFor(line.makingMode, makingValue, netWeightMg, metalValue);
  const result = computeSaleLine({
    grossWeightMg, stoneWeightMg, otherDeductionMg: 0, ratePerGramPaise,
    wastageBasisPoints: percentToBasisPoints(line.wastagePercent || "0") ?? 0,
    makingChargePaise, stoneChargePaise: paise(line.stoneChargeRupees), gstBasisPoints,
    lineDiscountPaise: paise(line.discountRupees), unitPricePaise, pieces,
  });
  return { ...result, pieces, makingValue, unitPricePaise, ratePerGramPaise };
}

/** What is wrong with a row, or null. */
export function docLineError(line: DocLine, c: ComputedDocLine): string | null {
  if (!line.productId && !line.itemName.trim()) return "Pick or type the item.";
  const byPiece = c.unitPricePaise > 0;
  if (byPiece && c.pieces < 1) return "Enter the Qty (pieces at the price per piece).";
  if (!byPiece && !(c.grossWeightMg > 0)) return "Enter the gross weight (or a price per piece).";
  if (c.grossWeightMg > 0 && !(c.netWeightMg > 0)) return "Enter the net weight.";
  if (!byPiece && !(c.ratePerGramPaise > 0)) return "Enter the rate per gram (or a price per piece).";
  if (line.makingMode === "percent" && c.makingValue > 10000) return "Making % must be 100 or less.";
  return null;
}

/** The fields every document line sends to the server. */
export function docLinePayload(line: DocLine, c: ComputedDocLine) {
  return {
    productId: line.productId || undefined,
    metalPurityId: line.metalPurityId || undefined,
    description: line.description.trim() || undefined,
    metal: line.metal || undefined,
    pieces: c.pieces,
    grossWeightMg: c.grossWeightMg,
    stoneWeightMg: c.stoneWeightMg,
    ratePerGramPaise: c.ratePerGramPaise,
    unitPricePaise: c.unitPricePaise || undefined,
    makingChargePaise: c.makingChargePaise,
    makingChargeMode: line.makingMode,
    makingChargeValue: c.makingValue,
    lineDiscountPaise: c.lineDiscountPaise || undefined,
    stoneChargePaise: c.stoneChargePaise,
  };
}

type RateRow = { purity: Doc<"metalPurities">; latest: Doc<"metalRates"> | null };

export function DocLinesTable({
  lines,
  onChange,
  computed,
  products,
  rates,
  showStone,
  showWastage,
  gst,
  extra,
}: {
  lines: DocLine[];
  onChange: (lines: DocLine[]) => void;
  computed: ComputedDocLine[];
  products: Doc<"products">[] | undefined;
  rates: RateRow[] | undefined;
  showStone: boolean;
  showWastage?: boolean;
  /** GST column (GST documents): tax rates to pick from. */
  gst?: { options: { id: string; name: string }[] };
  /** An extra column before Total, e.g. the box on a return. */
  extra?: { header: string; render: (line: DocLine, index: number, update: (patch: Partial<DocLine>) => void) => ReactNode };
}) {
  const update = (index: number, patch: Partial<DocLine>) => onChange(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const purityById = new Map((rates ?? []).map((r) => [r.purity._id as string, r]));
  const num = `${tblInput} w-full min-w-0 text-right font-mono`;

  function pickPurity(index: number, purityId: string) {
    const row = purityById.get(purityId);
    const line = lines[index];
    update(index, {
      metalPurityId: purityId as Id<"metalPurities">,
      metal: row?.purity.metal ?? line.metal,
      // Today's rate fills in when the rate is still empty.
      ratePerGramRupees: line.ratePerGramRupees || (row?.latest ? (row.latest.ratePerGramPaise / 100).toFixed(2) : ""),
    });
  }

  function pickItem(index: number, text: string, id: Id<"products"> | "") {
    const product = id ? products?.find((p) => p._id === id) : undefined;
    const line = lines[index];
    const patch: Partial<DocLine> = { itemName: text, productId: id };
    if (product?.metalPurityId && !line.metalPurityId) {
      const row = purityById.get(product.metalPurityId);
      patch.metalPurityId = product.metalPurityId;
      patch.metal = row?.purity.metal ?? line.metal;
      if (!line.ratePerGramRupees && row?.latest) patch.ratePerGramRupees = (row.latest.ratePerGramPaise / 100).toFixed(2);
    }
    if (product?.salePricePaise && !line.unitPriceRupees) patch.unitPriceRupees = (product.salePricePaise / 100).toFixed(2);
    update(index, patch);
  }

  return (
    <section className={panel}>
      <div className="overflow-x-auto">
        <table className={`${itemTable} min-w-[1180px] lg:min-w-[1180px]`}>
          <thead className={itemHead}>
            <tr>
              <th className={`${thCls} w-[34px]`}>Sl.</th>
              <th className={`${thCls} w-[150px]`}>Item</th>
              <th className={`${thCls} w-[78px]`}>Category</th>
              <th className={`${thCls} w-[130px]`}>Description</th>
              <th className={`${thCls} w-[78px]`}>Purity</th>
              <th className={`${thCls} w-[48px]`}>Qty</th>
              <th className={`${thCls} w-[76px]`}>Gross Wt<br />(g)</th>
              {showStone && <th className={`${thCls} w-[70px]`}>Stone Wt<br />(g)</th>}
              <th className={`${thCls} w-[76px]`}>Net Wt<br />(g)</th>
              <th className={`${thCls} w-[80px]`}>Rate<br />(₹/g)</th>
              <th className={`${thCls} w-[80px]`}>Price / pc<br />(₹)</th>
              <th className={`${thCls} w-[118px]`}>Making</th>
              {showWastage && <th className={`${thCls} w-[60px]`}>Wastage<br />%</th>}
              {showStone && <th className={`${thCls} w-[74px]`}>Stone chg.<br />(₹)</th>}
              <th className={`${thCls} w-[72px]`}>Discount<br />(₹)</th>
              {gst && <th className={`${thCls} w-[96px]`}>GST</th>}
              {extra && <th className={`${thCls} w-[140px]`}>{extra.header}</th>}
              <th className={`${thCls} w-[96px]`}>Total (₹)</th>
              <th className={`${thCls} w-[36px]`}><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, i) => {
              const c = computed[i];
              const row = `Row ${i + 1}`;
              return (
                <tr key={i} className={itemRow}>
                  <td className={`${tdCls} pt-2.5 text-center font-semibold`}>{i + 1}</td>
                  <td className={tdCls}>
                    <PickOrType
                      options={products?.map((p) => ({ id: p._id, name: p.name })) ?? []}
                      value={line.itemName}
                      onChange={(text, id) => pickItem(i, text, id)}
                      placeholder="Pick or type item"
                      ariaLabel={`${row} item`}
                      className={`${tblInput} w-full`}
                    />
                  </td>
                  <td className={tdCls}>
                    <select aria-label={`${row} category`} className="h-8 w-full min-w-0 rounded-md border bg-background px-1 text-sm" value={line.metal}
                      onChange={(e) => update(i, { metal: e.target.value as Metal | "", metalPurityId: purityById.get(line.metalPurityId)?.purity.metal === e.target.value ? line.metalPurityId : "" })}>
                      <option value="">—</option>
                      <option value="gold">Gold</option>
                      <option value="silver">Silver</option>
                    </select>
                  </td>
                  <td className={tdCls}>
                    <Input aria-label={`${row} description`} placeholder="Same as item" maxLength={80} value={line.description} onChange={(e) => update(i, { description: e.target.value })} className={`${tblInput} w-full`} />
                  </td>
                  <td className={tdCls}>
                    <select aria-label={`${row} purity`} className="h-8 w-full min-w-0 rounded-md border bg-background px-1 text-sm" value={line.metalPurityId} onChange={(e) => pickPurity(i, e.target.value)}>
                      <option value="">—</option>
                      {(rates ?? []).filter((r) => !line.metal || r.purity.metal === line.metal).map((r) => (
                        <option key={r.purity._id} value={r.purity._id}>{r.purity.label}</option>
                      ))}
                    </select>
                  </td>
                  <td className={tdCls}><Input aria-label={`${row} qty`} inputMode="numeric" placeholder="1" value={line.piecesText} onChange={(e) => update(i, { piecesText: e.target.value })} className={num} /></td>
                  <td className={tdCls}><Input aria-label={`${row} gross weight`} inputMode="decimal" placeholder="0.000" value={line.grossGrams} onChange={(e) => update(i, { grossGrams: e.target.value })} className={num} /></td>
                  {showStone && <td className={tdCls}><Input aria-label={`${row} stone weight`} inputMode="decimal" placeholder="0.000" value={line.stoneGrams} onChange={(e) => update(i, { stoneGrams: e.target.value, netGrams: "" })} className={num} /></td>}
                  <td className={tdCls}><Input aria-label={`${row} net weight`} inputMode="decimal" placeholder={line.grossGrams || "0.000"} value={line.netGrams} onChange={(e) => update(i, { netGrams: e.target.value })} className={num} /></td>
                  <td className={tdCls}><Input aria-label={`${row} rate per gram`} inputMode="decimal" placeholder="0.00" value={line.ratePerGramRupees} onChange={(e) => update(i, { ratePerGramRupees: e.target.value })} className={num} /></td>
                  <td className={tdCls}><Input aria-label={`${row} price per piece`} inputMode="decimal" placeholder="by rate/g" title="Leave blank to price by net weight × rate per gram" value={line.unitPriceRupees} onChange={(e) => update(i, { unitPriceRupees: e.target.value })} className={num} /></td>
                  <td className={tdCls}>
                    <div className="flex min-w-0 items-center">
                      <select aria-label={`${row} making charge type`} className="h-8 w-12 shrink-0 rounded-md border bg-background px-0.5 text-xs" value={line.makingMode} onChange={(e) => update(i, { makingMode: e.target.value as MakingChargeMode })}>
                        {MAKING_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                      <Input aria-label={`${row} making charge`} inputMode="decimal" placeholder="0" value={line.makingValue} onChange={(e) => update(i, { makingValue: e.target.value })} className={num} />
                    </div>
                    {line.makingMode !== "fixed" && c.makingChargePaise > 0 && <p className="mt-0.5 text-[10px] text-muted-foreground">= {formatPaise(c.makingChargePaise)}</p>}
                  </td>
                  {showWastage && <td className={tdCls}><Input aria-label={`${row} wastage percent`} inputMode="decimal" placeholder="0" value={line.wastagePercent} onChange={(e) => update(i, { wastagePercent: e.target.value })} className={num} /></td>}
                  {showStone && <td className={tdCls}><Input aria-label={`${row} stone charge`} inputMode="decimal" placeholder="0" value={line.stoneChargeRupees} onChange={(e) => update(i, { stoneChargeRupees: e.target.value })} className={num} /></td>}
                  <td className={tdCls}><Input aria-label={`${row} discount`} inputMode="decimal" placeholder="0" value={line.discountRupees} onChange={(e) => update(i, { discountRupees: e.target.value })} className={num} /></td>
                  {gst && (
                    <td className={tdCls}>
                      <select aria-label={`${row} GST`} className="h-8 w-full min-w-0 rounded-md border bg-background px-1 text-xs" value={line.taxConfigurationId} onChange={(e) => update(i, { taxConfigurationId: e.target.value as Id<"taxConfigurations"> | "" })}>
                        <option value="">0% (Nil)</option>
                        {gst.options.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                      {c.lineTaxPaise > 0 && <p className="mt-0.5 text-[10px] text-muted-foreground">= {formatPaise(c.lineTaxPaise)}</p>}
                    </td>
                  )}
                  {extra && <td className={tdCls}>{extra.render(line, i, (patch) => update(i, patch))}</td>}
                  <td className={`${tdCls} pt-2 text-right font-mono text-sm font-semibold tabular-nums`}>{formatPaise(c.lineTotalPaise)}</td>
                  <td className={`${tdCls} text-center`}>
                    {lines.length > 1 && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remove row ${i + 1}`} onClick={() => onChange(lines.filter((_, idx) => idx !== i))}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="border-t border-input bg-muted/30 px-3 py-2">
        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onChange([...lines, emptyDocLine()])}>
          <Plus className="h-3.5 w-3.5" />
          Add Row
        </Button>
      </div>
    </section>
  );
}

export type BillOptions = {
  discountMode: "none" | "percent" | "fixed";
  discountValue: string;
  oldItemRupees: string;
  oldItemNote: string;
};

export const emptyBillOptions = (): BillOptions => ({ discountMode: "none", discountValue: "", oldItemRupees: "", oldItemNote: "" });

/** Subtotal, discount, old-item deduction, GST and total — the same order as the New Sale bill. */
export function billTotals(computed: ComputedDocLine[], options: BillOptions, { floorAtZero = false } = {}) {
  const subtotalPaise = computed.reduce((sum, c) => sum + c.taxableValuePaise, 0);
  const taxPaise = computed.reduce((sum, c) => sum + c.lineTaxPaise, 0);
  const lineDiscountPaise = computed.reduce((sum, c) => sum + (c.lineDiscountPaise ?? 0), 0);
  const discountUnits = options.discountMode === "percent" ? percentToBasisPoints(options.discountValue || "0") ?? 0 : paise(options.discountValue);
  const discountPaise = Math.min(Math.max(0, subtotalPaise), options.discountMode === "percent" ? basisPointsOf(subtotalPaise, discountUnits) : options.discountMode === "fixed" ? discountUnits : 0);
  const oldItemDeductionPaise = paise(options.oldItemRupees);
  const raw = subtotalPaise - discountPaise - oldItemDeductionPaise + taxPaise;
  return { subtotalPaise, taxPaise, lineDiscountPaise, discountUnits, discountPaise, oldItemDeductionPaise, totalPaise: floorAtZero ? Math.max(0, raw) : raw };
}

/** The bill's discount and old-item deduction, as the server takes them. */
export function billOptionsPayload(options: BillOptions, totals: ReturnType<typeof billTotals>) {
  return {
    discountMode: options.discountMode,
    discountValue: options.discountMode === "none" ? 0 : totals.discountUnits,
    oldItemDeductionPaise: totals.oldItemDeductionPaise || undefined,
    oldItemDeductionNote: options.oldItemNote.trim() || undefined,
  };
}

export function BillOptionsPanel({ options, onChange, totals }: { options: BillOptions; onChange: (o: BillOptions) => void; totals: ReturnType<typeof billTotals> }) {
  const set = (patch: Partial<BillOptions>) => onChange({ ...options, ...patch });
  const row = "flex items-center justify-between gap-3 text-sm";
  return (
    <section className={`${panel} grid gap-4 p-3 sm:grid-cols-2`}>
      <div className="grid content-start gap-3">
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">Discount on the bill</span>
          <div className="flex gap-2">
            <select aria-label="Discount type" className="h-8 rounded-md border bg-background px-2 text-sm" value={options.discountMode} onChange={(e) => set({ discountMode: e.target.value as BillOptions["discountMode"] })}>
              <option value="none">No discount</option>
              <option value="percent">%</option>
              <option value="fixed">₹</option>
            </select>
            {options.discountMode !== "none" && (
              <Input aria-label="Discount" inputMode="decimal" placeholder="0" value={options.discountValue} onChange={(e) => set({ discountValue: e.target.value })} className="h-8 w-32 text-right font-mono" />
            )}
          </div>
        </div>
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">Old item deduction (₹)</span>
          <div className="flex gap-2">
            <Input aria-label="Old item deduction" inputMode="decimal" placeholder="0" value={options.oldItemRupees} onChange={(e) => set({ oldItemRupees: e.target.value })} className="h-8 w-32 text-right font-mono" />
            <Input aria-label="Old item note" placeholder="Note (e.g. old silver anklet 25 g)" maxLength={120} value={options.oldItemNote} onChange={(e) => set({ oldItemNote: e.target.value })} className="h-8 flex-1" />
          </div>
        </div>
      </div>
      <div className="grid content-start gap-1.5 sm:border-l sm:pl-4">
        <div className={row}><span>Subtotal</span><span className="font-mono">{formatPaise(totals.subtotalPaise)}</span></div>
        {totals.lineDiscountPaise > 0 && <div className={`${row} text-muted-foreground`}><span>Item discounts (included)</span><span className="font-mono">-{formatPaise(totals.lineDiscountPaise)}</span></div>}
        {totals.discountPaise > 0 && <div className={`${row} text-emerald-600`}><span>Discount</span><span className="font-mono">-{formatPaise(totals.discountPaise)}</span></div>}
        {totals.oldItemDeductionPaise > 0 && <div className={`${row} text-emerald-600`}><span>Old item deduction</span><span className="font-mono">-{formatPaise(totals.oldItemDeductionPaise)}</span></div>}
        {totals.taxPaise > 0 && <div className={row}><span>GST</span><span className="font-mono">{formatPaise(totals.taxPaise)}</span></div>}
        <div className={`${row} border-t pt-1.5 text-base font-semibold`}><span>Total</span><span className="font-mono">{formatPaise(totals.totalPaise)}</span></div>
      </div>
    </section>
  );
}
