/**
 * One formal, premium look for every billing / entry screen (New Bill, New Purchase,
 * quotations, orders, returns): plain bordered panels in the app theme
 * colours and an item table that fits the screen.
 */
export const panel = "overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs";
export const panelHead =
  "flex items-center gap-2 border-b border-border/70 bg-muted/40 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-foreground";
export const formRow = "grid grid-cols-[84px_1fr] items-center gap-2";
export const formLabel = "text-xs font-medium text-muted-foreground";
export const thCls =
  "border-r border-b border-border/70 px-2 py-2 text-center text-[11px] font-bold uppercase tracking-wider text-muted-foreground last:border-r-0";
export const tdCls = "border-r border-border/60 px-1 py-1 align-top last:border-r-0";
export const tblInput = "h-8 px-1.5 text-sm";
export const itemTable = "w-full min-w-[720px] table-fixed border-collapse text-sm lg:min-w-0";
export const itemHead = "sticky top-0 z-10 bg-muted/70 backdrop-blur-xs";
export const itemRow = "border-b border-border/60 bg-card hover:bg-muted/20 transition-colors";

/* Spreadsheet-style item table (New Sale, New Purchase). */
/** Desktop: a box in a cell has no border of its own and fills the cell; the cell being typed in gets an inset outline + light gold tint. Phone cards keep bordered boxes. */
export const cellFlat =
  "md:h-10 md:rounded-none md:border-0 md:bg-transparent md:shadow-none md:px-2 md:text-[13px] md:focus-visible:ring-2 md:focus-visible:ring-inset md:focus-visible:ring-[#D4AF37] md:focus-visible:bg-[#D4AF37]/5 md:focus:ring-2 md:focus:ring-inset md:focus:ring-[#D4AF37] md:focus:bg-[#D4AF37]/5";
/** Number box in the item table. */
export const cellNumInput = `h-8 w-full min-w-0 px-1 text-right font-mono text-xs tabular-nums max-md:h-10 max-md:text-sm ${cellFlat}`;
/** Desktop item cells: no padding, so the box is the whole cell (helper text under it keeps a little padding). */
export const cellFill = "md:p-0 md:[&>p]:px-1.5 md:[&>p]:pb-1";
/** Phone: a table cell becomes a labelled field in the item card (label from data-label). */
export const mobileCell =
  "max-md:block max-md:border-0 max-md:p-0 max-md:before:mb-0.5 max-md:before:block max-md:before:text-[10px] max-md:before:font-semibold max-md:before:uppercase max-md:before:tracking-wide max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]";
/** Phone: an item row becomes a card on a 6-column grid. */
export const mobileCardRow =
  "max-md:relative max-md:mb-3 max-md:grid max-md:grid-cols-6 max-md:gap-x-2.5 max-md:gap-y-2.5 max-md:rounded-xl max-md:border max-md:border-border/80 max-md:bg-card max-md:p-3.5 max-md:shadow-xs";
/** Width in px for a number column: wide enough for the longest value typed (13px mono ≈ 8px a character). */
export function fitColumnPx(minChars: number, values: string[]) {
  return Math.max(minChars, ...values.map((v) => v.length)) * 8 + 20;
}
/** Click anywhere in an item cell → its box gets the cursor (the item picker opens). */
export function focusCellBox(e: { target: EventTarget; preventDefault: () => void }) {
  const cell = e.target as HTMLElement;
  if (cell.tagName !== "TD") return;
  const box = cell.querySelector<HTMLElement>("input:not([disabled]), select, button");
  if (!box) return;
  e.preventDefault();
  box.focus();
  if (box.tagName === "BUTTON") box.click();
}
