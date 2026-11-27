/** Shared by the Vyapar-style profit reports (item, category, P&L). */

export type ProfitView = "vyapar" | "cost";
export const PROFIT_VIEWS: { value: ProfitView; label: string }[] = [
  { value: "vyapar", label: "Vyapar (stock based)" },
  { value: "cost", label: "Cost of goods sold" },
];

/** Vyapar's Item Wise Profit And Loss columns (shared with the category report's expanded rows). */
export const VYAPAR_ITEM_COLUMNS = [
  { key: "sale", label: "Sale", pick: "salePaise" },
  { key: "cr", label: "Cr. Note / Sale Return", pick: "saleReturnPaise" },
  { key: "purchase", label: "Purchase", pick: "purchasePaise" },
  { key: "dr", label: "Dr. Note / Purchase Return", pick: "purchaseReturnPaise" },
  { key: "open", label: "Opening Stock", pick: "openingPaise" },
  { key: "close", label: "Closing Stock", pick: "closingPaise" },
  { key: "taxr", label: "Tax Receivable", pick: "taxReceivablePaise" },
  { key: "taxp", label: "Tax Payable", pick: "taxPayablePaise" },
] as const;

export const VYAPAR_NOTE =
  "Net Profit/Loss = Sale − Cr. Note − Purchase + Dr. Note − Opening Stock + Closing Stock + Tax Receivable − Tax Payable. Stock is valued at each item's purchase price.";
