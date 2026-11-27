"use client";

import { use, useRef } from "react";
import { useQuery } from "convex/react";
import { MapPin, Phone, Printer } from "lucide-react";
import { api } from "../../../../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { mgToGramsDisplay } from "@/lib/jewelry-calc";
import { amountInWordsFromPaise } from "@/lib/amount-in-words";
import { BUSINESS_PROFILE_DEFAULTS } from "@/lib/business-profile-defaults";
import { withGstStateCode } from "@/lib/gst-state-codes";
import { PAPER, PrintPageStyle, useFitToPaper } from "@/components/print-sheet";
import type { Id } from "../../../../../../../convex/_generated/dataModel";

/** Same A5 landscape design as the sales invoice: header card, party + bill details, 6-row item table, totals at the bottom of the page. */
const MIN_ITEM_ROWS = 6;

const PAYMENT_MODE_LABEL: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  cheque: "Cheque",
  bank_transfer: "Bank Transfer",
};

/** Item lines use whole rupees, like the sales invoice. */
function rupees(paise: number) {
  return `₹${Math.round(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}
/** Totals and GST print to the paisa. */
function rupeesExact(paise: number) {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function PurchaseBillPrintPage({ params }: { params: Promise<{ purchaseId: string }> }) {
  const { purchaseId } = use(params);
  const data = useQuery(api.purchases.getPrintData, { purchaseId: purchaseId as Id<"purchases"> });
  const sheetRef = useRef<HTMLDivElement>(null);
  const paper = PAPER.a5;
  const fit = useFitToPaper(sheetRef, paper, [data]);
  if (data === undefined) return <p className="p-8 text-sm text-muted-foreground">Loading bill…</p>;
  if (!data) return <p className="p-8 text-sm text-destructive">This purchase bill is unavailable in the current company.</p>;
  const { purchase, items, supplier, organization, payment, logoUrl } = data;

  const isGst = purchase.taxPaise > 0;
  const columnCount = isGst ? 10 : 9;
  const cellPad = "px-[0.7mm] py-[1mm]";
  const cell = `${cellPad} border border-[#6e5d3a] whitespace-nowrap tabular-nums`;
  const boxPad = "px-1.5 py-1";
  const totalPieces = items.reduce((sum, i) => sum + (i.pieces ?? 0), 0);
  const totalGrossMg = items.reduce((sum, i) => sum + i.grossWeightMg, 0);
  const totalNetMg = items.reduce((sum, i) => sum + i.netWeightMg, 0);
  const totalMakingPaise = items.reduce((sum, i) => sum + i.makingChargePaise, 0);
  // GST: CGST + SGST within the shop's state, IGST from another state.
  const shopState = organization?.state || BUSINESS_PROFILE_DEFAULTS.state;
  const interState = !!purchase.stateOfSupply && purchase.stateOfSupply !== shopState;
  const gstPercent = isGst && purchase.subtotalPaise > 0 ? Math.round((purchase.taxPaise / purchase.subtotalPaise) * 1000) / 10 : 0;
  const halfTaxPaise = Math.floor(purchase.taxPaise / 2);
  const balanceDuePaise = Math.max(0, purchase.totalPaise - purchase.amountPaidPaise);
  const paymentType = payment?.mode ? PAYMENT_MODE_LABEL[payment.mode] ?? payment.mode.replaceAll("_", " ") : "Credit";

  return (
    <div className="min-h-screen bg-muted/40 py-8 print:min-h-0 print:bg-white print:py-0">
      <style>{`
        [data-purchase-items] th, [data-purchase-items] td { font-size: 7pt; }
      `}</style>
      <PrintPageStyle paper={paper} />
      <div className="mx-auto mb-4 flex w-[204mm] max-w-full justify-end print:hidden">
        <Button onClick={() => window.print()}><Printer className="h-4 w-4" />Print purchase bill (A5)</Button>
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <div
          ref={sheetRef}
          data-print-sheet
          style={{ ...fit.style, height: `${(paper.heightMm - 1) / fit.zoom}mm` }}
          className="mx-auto flex w-[204mm] flex-col gap-1 bg-white p-1.5 text-sm text-[#13253f] shadow-sm print:shadow-none"
        >
          <h1 className="-mb-0.5 text-center text-xl font-bold tracking-[0.35em] text-[#13253f]">
            {purchase.documentType === "purchase_return" ? "Purchase Return" : purchase.documentType === "purchase_order" ? "Purchase Order" : "Purchase Bill"}
          </h1>
          {purchase.status === "cancelled" && <p className="text-center font-bold text-red-700">CANCELLED · {purchase.cancelReason}</p>}

          {/* Shop header card. */}
          <div className="flex items-center justify-between gap-2 border border-[#8a7a55] border-l-4 border-l-[#6e5d3a] bg-[#f6f1e3] px-2 py-1">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex w-[30mm] shrink-0 flex-col items-center justify-center bg-white py-0.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logoUrl || "/nrk-logo-gold.png"} alt="Shop logo" className="h-[15mm] w-[26mm] shrink-0 object-contain" />
                <p className="mt-0.5 text-center font-serif text-[8px] italic text-[#8a6d2b]">{organization?.motto || BUSINESS_PROFILE_DEFAULTS.motto}</p>
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-extrabold tracking-tight text-[#13253f]">{organization?.name || BUSINESS_PROFILE_DEFAULTS.name}</h2>
                <p className="text-[10px] font-bold text-[#13253f]">{organization?.tagline || BUSINESS_PROFILE_DEFAULTS.tagline}</p>
                <p className="flex items-start gap-1.5 whitespace-pre-line text-[8px] text-[#2b3a52]">
                  <MapPin className="mt-px h-2.5 w-2.5 shrink-0 text-[#6e5d3a]" aria-hidden />
                  <span>{organization?.address || BUSINESS_PROFILE_DEFAULTS.address}</span>
                </p>
                <p className="flex items-center gap-1.5 text-[8px] text-[#2b3a52]">
                  <Phone className="h-2.5 w-2.5 shrink-0 text-[#6e5d3a]" aria-hidden />
                  <span>{organization?.phone || BUSINESS_PROFILE_DEFAULTS.phone}</span>
                </p>
                {isGst && organization?.gstin && <p className="text-[8px] font-semibold text-[#2b3a52]">GSTIN: {organization.gstin}</p>}
              </div>
            </div>
            <p className="shrink-0 self-start rounded-full border border-[#8a7a55] bg-white px-2 py-0.5 text-[8px] font-semibold text-[#13253f]">
              State: {isGst ? withGstStateCode(shopState) : shopState}
            </p>
          </div>

          {/* Party | Bill details */}
          <div className="grid grid-cols-[2fr_1fr] gap-1 text-[9px]">
            <div className="border border-[#8a7a55] border-l-4 border-l-[#6e5d3a] bg-[#f6f1e3] px-2 py-1">
              <p className="text-[9px] font-bold uppercase tracking-wide text-[#6e5d3a]">Party</p>
              <p className="text-sm font-bold text-[#13253f]">{supplier?.name ?? "Party"}</p>
              {supplier?.phone && <p className="text-[#2b3a52]">{supplier.phone}</p>}
              {supplier?.gstin && <p>GSTIN: {supplier.gstin}</p>}
            </div>
            <div className="border border-[#8a7a55] bg-[#f6f1e3] px-2 py-1">
              <p className="text-[9px] font-bold uppercase tracking-wide text-[#6e5d3a]">Bill Details</p>
              <p className="font-bold">No.: {purchase.invoiceNumber}</p>
              {purchase.supplierBillNumber && <p>Invoice No.: {purchase.supplierBillNumber}</p>}
              <p>Date: {new Date(purchase.createdAt).toLocaleDateString("en-IN")}</p>
            </div>
          </div>

          {/* Item table: stretches to fill the page so the totals stay at the bottom. */}
          <div className="flex min-h-0 flex-1 flex-col">
            <table className="h-full w-full table-fixed border-collapse border-2 border-[#6e5d3a] bg-white leading-tight" data-purchase-items>
              <colgroup>
                {(isGst
                  ? ["5%", "19%", "7%", "7%", "5%", "11%", "11%", "11%", "10%", "14%"]
                  : ["6%", "22%", "8%", "6%", "12%", "12%", "11%", "10%", "13%"]
                ).map((width, index) => <col key={index} style={{ width }} />)}
              </colgroup>
              <thead>
                <tr className="bg-[#f3eedf] font-bold text-[#13253f]">
                  <th className={`${cell} text-center`}>Sl.No</th>
                  <th className={`${cell} text-left`}>Description</th>
                  {isGst && <th className={`${cell} text-center`}>HSN</th>}
                  <th className={`${cell} text-center`}>Purity</th>
                  <th className={`${cell} text-center`}>Qty</th>
                  <th className={`${cell} text-center`}>Gross Wt</th>
                  <th className={`${cell} text-center`}>Net Wt</th>
                  <th className={`${cell} text-right`}>Rate(₹)</th>
                  <th className={`${cell} text-right`}>Making(₹)</th>
                  <th className={`${cell} text-right`}>Total(₹)</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={item._id}>
                    <td className={`${cell} text-center`}>{i + 1}</td>
                    <td className={`${cell} whitespace-normal`}>{item.label}</td>
                    {isGst && <td className={`${cell} text-center`}>{item.hsnCode ?? ""}</td>}
                    <td className={`${cell} text-center`}>{item.purityLabel ?? "—"}</td>
                    <td className={`${cell} text-center`}>{item.pieces ?? 0}</td>
                    <td className={`${cell} text-center`}>{mgToGramsDisplay(item.grossWeightMg)}</td>
                    <td className={`${cell} text-center`}>{mgToGramsDisplay(item.netWeightMg)}</td>
                    <td className={`${cell} text-right`}>{item.unitPricePaise ? `${rupees(item.unitPricePaise)}/pc` : rupees(item.ratePerGramPaise)}</td>
                    <td className={`${cell} text-right`}>{rupees(item.makingChargePaise)}</td>
                    <td className={`${cell} text-right`}>{rupees(item.lineTotalPaise)}</td>
                  </tr>
                ))}
                {Array.from({ length: Math.max(0, MIN_ITEM_ROWS - items.length) }, (_, i) => (
                  <tr key={`blank-${i}`}>
                    {Array.from({ length: columnCount }, (_, col) => (
                      <td key={col} className={`${cellPad} border-x border-[#6e5d3a]`}>&nbsp;</td>
                    ))}
                  </tr>
                ))}
                <tr className="h-full">
                  {Array.from({ length: columnCount }, (_, col) => (
                    <td key={col} className="border-x border-[#6e5d3a] p-0" />
                  ))}
                </tr>
                <tr className="bg-[#f3eedf] font-bold">
                  <td className={cell} colSpan={isGst ? 4 : 3}>Sub Total</td>
                  <td className={`${cell} text-center`}>{totalPieces}</td>
                  <td className={`${cell} text-center`}>{mgToGramsDisplay(totalGrossMg)}</td>
                  <td className={`${cell} text-center`}>{mgToGramsDisplay(totalNetMg)}</td>
                  <td className={cell} />
                  <td className={`${cell} text-right`}>{rupees(totalMakingPaise)}</td>
                  <td className={`${cell} text-right`}>{rupees(purchase.subtotalPaise)}</td>
                </tr>
                {[
                  ...(isGst ? [{ label: `Tax (GST ${gstPercent}%)`, value: rupeesExact(purchase.taxPaise) }] : []),
                  ...(purchase.roundOffPaise ? [{ label: "Round Off", value: rupeesExact(purchase.roundOffPaise) }] : []),
                ].map((row) => (
                  <tr key={row.label}>
                    <td className={`${cellPad} border border-[#6e5d3a]`} colSpan={columnCount - 3} />
                    <td className={`${cellPad} border border-[#6e5d3a] bg-[#f3eedf] text-right font-semibold`} colSpan={2}>{row.label}</td>
                    <td className={`${cell} text-right font-semibold`}>{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Amount in words · payment type · GST breakup · grand total. */}
          <div className={`grid items-stretch gap-1 text-[9px] ${isGst ? "grid-cols-[1.3fr_0.8fr_1fr_1fr]" : "grid-cols-[1.6fr_1fr_1.05fr]"}`}>
            <div className={`border border-[#8a7a55] bg-white ${boxPad}`}>
              <p className="font-bold">Amount in words</p>
              <p>{amountInWordsFromPaise(purchase.totalPaise)}</p>
            </div>
            <div className={`border border-[#8a7a55] bg-white ${boxPad}`}>
              <p className="font-bold">Payment type</p>
              <p>{paymentType}</p>
            </div>
            {isGst && (
              <div className={`border border-[#8a7a55] bg-white ${boxPad}`}>
                <TotalsLine label="Taxable Value" value={rupeesExact(purchase.subtotalPaise)} />
                {interState ? (
                  <TotalsLine label={`IGST @ ${gstPercent}%`} value={rupeesExact(purchase.taxPaise)} />
                ) : (
                  <>
                    <TotalsLine label={`CGST @ ${gstPercent / 2}%`} value={rupeesExact(halfTaxPaise)} />
                    <TotalsLine label={`SGST @ ${gstPercent / 2}%`} value={rupeesExact(purchase.taxPaise - halfTaxPaise)} />
                  </>
                )}
                <TotalsLine label={`Total Tax (GST ${gstPercent}%)`} value={rupeesExact(purchase.taxPaise)} bold />
              </div>
            )}
            <div className={`border border-[#8a7a55] bg-[#f3eedf] ${boxPad}`}>
              <div className="flex justify-between gap-2 border-b border-[#8a7a55] pb-0.5 text-[11px] font-extrabold text-[#13253f]">
                <span>Grand Total</span>
                <span className="tabular-nums">{rupeesExact(purchase.totalPaise)}</span>
              </div>
              <div className="pt-0.5 text-[#2b3a52]">
                <TotalsLine label="Amount paid" value={rupeesExact(purchase.amountPaidPaise)} />
                <TotalsLine label="Balance due" value={rupeesExact(balanceDuePaise)} />
              </div>
            </div>
          </div>

          <div className="flex items-end justify-end gap-4 pt-3">
            <p className="min-w-[45mm] shrink-0 rounded-b-md border-b-2 border-[#6e5d3a] pb-0.5 text-center text-[10px] font-bold text-[#13253f]">
              For {organization?.name || BUSINESS_PROFILE_DEFAULTS.name}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TotalsLine({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "font-bold" : "font-semibold"}`}>
      <span className="min-w-0 tracking-tight">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}
