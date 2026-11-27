/**
 * Staff access per sidebar menu: View / Add / Edit / Delete.
 * Pure code: used by the server (every save is checked) and by the app (menus, pages, buttons).
 *
 * Owner and Admin always have full access. Staff get the boxes the Owner ticks in
 * Settings → Users and Roles. Logins made before custom access existed keep the
 * access of their old role (see presetForRole).
 */

export const AREAS = [
  { key: "home", label: "Home (dashboard)", viewOnly: true },
  { key: "parties", label: "Parties (customers & suppliers)" },
  { key: "items", label: "Items" },
  { key: "sale", label: "Sale" },
  { key: "purchase", label: "Purchase & Expense" },
  { key: "boxes", label: "Box Management" },
  { key: "cashBank", label: "Cash & Bank" },
  { key: "metalRates", label: "Metal Rates" },
  { key: "gst", label: "GST" },
  { key: "reports", label: "Reports", viewOnly: true },
  { key: "girvi", label: "Girvi / Metal Loans" },
  { key: "notes", label: "Notes" },
  { key: "settings", label: "Settings (business profile, templates, purity, booking years, audit trail; Edit also allows backup download)" },
] as const;

export type Area = (typeof AREAS)[number]["key"];
export const ACTIONS = ["view", "add", "edit", "delete"] as const;
export type Action = (typeof ACTIONS)[number];
export type AreaRights = Record<Action, boolean>;
export type Permissions = Record<Area, AreaRights>;
/** How a staff login's access is stored on its membership. */
export type AreaAccess = { area: string } & AreaRights;

export const AREA_KEYS = AREAS.map((a) => a.key) as Area[];
export const ACTION_LABEL: Record<Action, string> = { view: "view", add: "add", edit: "edit", delete: "delete" };

const NONE: AreaRights = { view: false, add: false, edit: false, delete: false };
const ALL: AreaRights = { view: true, add: true, edit: true, delete: true };

function build(fill: (area: Area) => AreaRights): Permissions {
  return Object.fromEntries(AREA_KEYS.map((area) => [area, fill(area)])) as Permissions;
}

export function fullPermissions(): Permissions {
  return build((area) => cleanRights(area, ALL));
}

export function isFullRole(role: string) {
  return role === "owner" || role === "admin";
}

/** Home and Reports are view only; Add / Edit / Delete need View. */
function cleanRights(area: Area, rights: Partial<AreaRights>): AreaRights {
  const viewOnly = area === "home" || area === "reports";
  const add = !viewOnly && !!rights.add;
  const edit = !viewOnly && !!rights.edit;
  const del = !viewOnly && !!rights.delete;
  return { view: !!rights.view || add || edit || del, add, edit, delete: del };
}

/** Access of the fixed roles used before custom access: what each could do then. */
export function presetForRole(role: string): Permissions {
  if (isFullRole(role)) return fullPermissions();
  const view = (area: Area) => area !== "girvi" && area !== "notes";
  const extra: Partial<Record<Area, Partial<AreaRights>>> =
    role === "billing_operator" ? { sale: { add: true }, parties: { add: true } }
    : role === "inventory_manager" ? { items: { add: true, edit: true }, boxes: { add: true, edit: true, delete: true }, parties: { add: true } }
    : role === "purchase_manager" ? { purchase: { add: true, edit: true }, parties: { add: true } }
    : role === "accountant" ? { cashBank: { add: true }, purchase: { add: true }, parties: { add: true } }
    : {};
  return build((area) => cleanRights(area, { view: view(area), ...extra[area] }));
}

/** Ready-made sets of ticks for the Owner to start from. */
export const PRESETS: { key: string; label: string; permissions: () => Permissions }[] = [
  { key: "view", label: "View only", permissions: () => presetForRole("staff") },
  { key: "billing", label: "Billing counter", permissions: () => presetForRole("billing_operator") },
  { key: "inventory", label: "Stock / boxes", permissions: () => presetForRole("inventory_manager") },
  { key: "purchase", label: "Purchase", permissions: () => presetForRole("purchase_manager") },
  { key: "accounts", label: "Accounts", permissions: () => presetForRole("accountant") },
  { key: "none", label: "Clear all", permissions: () => build(() => ({ ...NONE })) },
];

export function permissionsFromAccess(access: readonly AreaAccess[]): Permissions {
  return build((area) => cleanRights(area, access.find((a) => a.area === area) ?? NONE));
}

export function accessFromPermissions(permissions: Permissions): AreaAccess[] {
  return AREA_KEYS.map((area) => ({ area, ...cleanRights(area, permissions[area]) }));
}

/** The access a login really has in its company. */
export function resolvePermissions(role: string, access: readonly AreaAccess[] | undefined): Permissions {
  if (isFullRole(role)) return fullPermissions();
  return access ? permissionsFromAccess(access) : presetForRole(role);
}

/** Menus the Owner's private switch closes for every login, the Owner included. */
export const PRIVATE_AREAS: readonly Area[] = ["girvi", "notes"];

/** The same rights with the private menus closed. */
export function withPrivateAreasClosed(permissions: Permissions): Permissions {
  return build((area) => (PRIVATE_AREAS.includes(area) ? { ...NONE } : permissions[area]));
}

export function hasAnyWrite(permissions: Permissions) {
  return AREA_KEYS.some((area) => permissions[area].add || permissions[area].edit || permissions[area].delete);
}

/** Purchase prices (cost) show to logins that buy stock or manage items. */
export function canSeeCost(permissions: Permissions) {
  return permissions.purchase.add || permissions.purchase.edit || permissions.items.edit;
}

/**
 * Screens only the Owner / Admin can open, whatever is ticked: logins and access
 * (so staff cannot give themselves more), companies, and bulk delete. Every other
 * settings screen opens with the Settings tick; Restore and Clear Data on the
 * Backup screen stay Owner / Admin.
 */
export const FULL_ONLY_PATHS = ["/manage-data", "/settings/users", "/settings/companies"];

/** The menu a record belongs to, for its Delete right. */
export const TABLE_AREA: Record<string, Area> = {
  customers: "parties",
  suppliers: "parties",
  stockGroups: "items",
  stockCategories: "items",
  products: "items",
  metalPurities: "settings",
  boxes: "boxes",
  taxConfigurations: "gst",
  bankAccounts: "cashBank",
  sales: "sale",
  purchases: "purchase",
  expenses: "purchase",
  girviLoans: "girvi",
};
