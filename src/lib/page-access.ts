import { FULL_ONLY_PATHS, type Action, type Area, type Permissions } from "../../convex/lib/permissions";

/** Which sidebar menu a screen belongs to (longest matching path wins). */
const PATH_AREA: [string, Area][] = [
  ["/girvi", "girvi"],
  ["/notes", "notes"],
  ["/customers", "parties"],
  ["/suppliers", "parties"],
  ["/inventory", "items"],
  ["/inventory/adjustments", "boxes"],
  ["/inventory/journal", "boxes"],
  ["/inventory/transfers", "boxes"],
  ["/boxes", "boxes"],
  ["/sales", "sale"],
  ["/purchases", "purchase"],
  ["/cash-bank", "cashBank"],
  ["/metal-rates", "metalRates"],
  ["/gst", "gst"],
  ["/settings/gst", "gst"],
  ["/reports/gst", "gst"],
  ["/reports/gstr-1", "gst"],
  ["/reports/gstr-2", "gst"],
  ["/reports/gstr-3b", "gst"],
  ["/reports/gstr-9", "gst"],
  ["/reports/hsn-summary", "gst"],
  ["/reports/gst-rate", "gst"],
  ["/reports", "reports"],
  ["/settings", "settings"],
  ["/backup", "settings"],
];

/** Screens that create a bill: they need Add (or Edit, to change a saved bill). */
const WRITE_PATHS: [string, Area][] = [
  ["/sales/new", "sale"],
  ["/purchases/new", "purchase"],
];

const under = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

export function areaForPath(href: string): Area | null {
  const pathname = href.split("?")[0];
  if (pathname === "/") return "home";
  let best: [string, Area] | null = null;
  for (const entry of PATH_AREA) if (under(pathname, entry[0]) && (!best || entry[0].length > best[0].length)) best = entry;
  return best?.[1] ?? null;
}

/** Whether a login may open a screen. */
export function canOpenPath(href: string, permissions: Permissions, full: boolean) {
  const pathname = href.split("?")[0];
  // Owner / Admin open everything, except a menu the server has closed (its View unticked).
  if (full) {
    const area = areaForPath(pathname);
    return area ? permissions[area].view : true;
  }
  if (FULL_ONLY_PATHS.some((path) => under(pathname, path))) return false;
  const write = WRITE_PATHS.find(([path]) => under(pathname, path));
  if (write) return permissions[write[1]].add || permissions[write[1]].edit;
  const area = areaForPath(pathname);
  return area ? permissions[area].view : true;
}

export function can(permissions: Permissions, _full: boolean, area: Area, action: Action) {
  return permissions[area][action];
}
