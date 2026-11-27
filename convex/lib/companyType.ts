/**
 * What each company type allows. Pure code: used by the server and the app.
 *
 * New companies are one of two purposes, each for gold and silver:
 * - "Retail Billing" (daily_sales): bills without GST only; stock in boxes.
 * - "GST Billing" (gst): GST bills only; stock in boxes plus item-wise stock.
 * Older companies may still be gst_gold / gst_silver (same as gst) or:
 * - multipurpose: GST and Daily Sales bills in one company (chosen per bill);
 *   stock like a GST company. GST bills get their own number series (GST-0001…).
 */
export type CompanyType = "daily_sales" | "gst" | "gst_gold" | "gst_silver" | "multipurpose";

/** The purposes a new company can be made with. */
export const NEW_COMPANY_TYPES = ["gst", "daily_sales"] as const;

function isGstOnly(companyType: string | undefined) {
  return companyType === "gst" || companyType === "gst_gold" || companyType === "gst_silver";
}

/** "gst": always GST. "daily": never GST. "both": the bill chooses. */
export type BillingMode = "gst" | "daily" | "both";

export function billingMode(companyType: string | undefined): BillingMode {
  if (isGstOnly(companyType)) return "gst";
  if (companyType === "multipurpose") return "both";
  // Companies made before company types existed bill like Daily Sales, with GST allowed.
  return companyType === "daily_sales" ? "daily" : "both";
}

/** Item-wise (loose) stock besides boxes: GST and Multipurpose companies. */
export function hasItemStock(companyType: string | undefined) {
  return isGstOnly(companyType) || companyType === "multipurpose";
}

/** Throws when a bill's GST choice doesn't fit the company. */
export function assertBillGstAllowed(companyType: string | undefined, isGst: boolean) {
  const mode = billingMode(companyType);
  if (mode === "daily" && isGst) throw new Error("GST bills belong in a GST Billing company. Switch companies first.");
  if (mode === "gst" && !isGst) throw new Error("This is a GST company. GST billing must stay enabled.");
}

/** Prefix of the separate GST bill series in a Multipurpose company. */
export const GST_SERIES_PREFIX = "GST-";

/** Whether this bill uses the separate GST number series. */
export function usesGstSeries(companyType: string | undefined, isGst: boolean) {
  return companyType === "multipurpose" && isGst;
}

export const COMPANY_TYPE_LABEL: Record<CompanyType, string> = {
  gst: "GST Billing",
  daily_sales: "Retail Billing",
  gst_gold: "GST Billing",
  gst_silver: "GST Billing",
  multipurpose: "GST + Retail Billing",
};

/** What the app calls a company's purpose. */
export function companyTypeLabel(companyType: string | undefined) {
  return COMPANY_TYPE_LABEL[companyType as CompanyType] ?? "Retail Billing";
}

/** GST-only company (GST Billing, including older Gold / Silver ones). */
export function isGstOnlyCompany(companyType: string | undefined) {
  return isGstOnly(companyType);
}
