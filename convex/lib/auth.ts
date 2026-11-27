import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Doc, Id } from "../_generated/dataModel";
import { ACCOUNT_LOCKED_MESSAGE, accountLockOf } from "./accountLock";
import { activeMemberships, isCompanyHidden, isPrivateSwitchOn, visibleMemberships } from "./hiddenMode";
import { AREAS, PRIVATE_AREAS, canSeeCost, hasAnyWrite, isFullRole, resolvePermissions, withPrivateAreasClosed, type Action, type Area, type Permissions } from "./permissions";

export type Role = Doc<"memberships">["role"];

export type AuthContext = {
  userId: Id<"users">;
  organizationId: Id<"organizations">;
  branchId: Id<"branches"> | undefined;
  role: Role;
  membershipId: Id<"memberships">;
  /** Owner / Admin: everything. */
  full: boolean;
  /** View / Add / Edit / Delete per sidebar menu (all true for Owner / Admin). */
  permissions: Permissions;
  /** The Owner's private switch is on: Girvi and Notes are closed, even to Owner / Admin. */
  privateClosed: boolean;
};

/** What a function needs: e.g. { area: "sale", action: "add" }. Several actions = any one of them. */
export type Need = { area: Area; action: Action | Action[] };

/**
 * Resolves the signed-in user's active membership. Every org-scoped query or
 * mutation must call this instead of trusting a client-supplied organizationId.
 *
 * Saving is closed by default: in a mutation, a login that is not Owner / Admin is
 * refused unless the function says which menu right it needs (`need`), and that box
 * is ticked for the login. A query with `need` checks it too.
 */
export async function requireAuthContext(ctx: QueryCtx | MutationCtx, need?: Need): Promise<AuthContext> {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated");
  }
  // A locked login reaches nothing until the Owner / Admin unlocks it.
  if (await accountLockOf(ctx, userId)) throw new ConvexError(ACCOUNT_LOCKED_MESSAGE);

  const preference = await ctx.db.query("currentOrganizations")
    .withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").first();
  const selectedMembership = preference ? await ctx.db.query("memberships")
    .withIndex("by_user_and_org", (q) => q.eq("userId", userId).eq("organizationId", preference.organizationId))
    .filter((q) => q.eq(q.field("status"), "active"))
    .filter((q) => q.eq(q.field("deletedAt"), undefined))
    .first() : null;
  let membership = selectedMembership ?? await ctx.db
    .query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .filter((q) => q.eq(q.field("status"), "active"))
    .filter((q) => q.eq(q.field("deletedAt"), undefined))
    .first();
  // A hidden Daily Sales company is out of reach: work in another company instead.
  if (membership && await isCompanyHidden(ctx, await ctx.db.get(membership.organizationId))) {
    membership = (await visibleMemberships(ctx, await activeMemberships(ctx, userId)))[0] ?? null;
  }

  if (!membership) {
    throw new ConvexError("No active organization membership");
  }

  const auth: AuthContext = {
    userId,
    organizationId: membership.organizationId,
    branchId: membership.branchId,
    role: membership.role,
    membershipId: membership._id,
    full: isFullRole(membership.role),
    permissions: resolvePermissions(membership.role, membership.access),
    privateClosed: false,
  };
  if (await isPrivateSwitchOn(ctx, membership.organizationId)) {
    auth.privateClosed = true;
    auth.permissions = withPrivateAreasClosed(auth.permissions);
  }

  if (need) requirePermission(auth, need.area, need.action);
  // Query contexts have a read-only db without `insert`.
  else if (!auth.full && isMutationContext(ctx)) throw new ConvexError(writeRefusal(auth));
  return auth;
}

export const VIEW_ONLY_MESSAGE = "View-only access: your login can see data but cannot add, edit or delete. Ask the Owner to make this change.";

function writeRefusal(auth: AuthContext) {
  return hasAnyWrite(auth.permissions) ? "Only the Owner or Admin can do this." : VIEW_ONLY_MESSAGE;
}

/** Throws unless the login has the right in that menu (any of several actions). Owner / Admin always pass. */
export function requirePermission(auth: AuthContext, area: Area, action: Action | Action[]) {
  // Closed by the private switch: answer like any page the login cannot use.
  if (auth.privateClosed && PRIVATE_AREAS.includes(area)) throw new ConvexError("Not found");
  if (auth.full) return;
  const actions = Array.isArray(action) ? action : [action];
  if (actions.some((a) => auth.permissions[area][a])) return;
  const writing = actions.some((a) => a !== "view");
  if (writing && !hasAnyWrite(auth.permissions)) throw new ConvexError(VIEW_ONLY_MESSAGE);
  const label = AREAS.find((a) => a.key === area)?.label.replace(/ \(.*\)$/, "") ?? area;
  throw new ConvexError(`Your login cannot ${actions.join(" or ")} in ${label}. Ask the Owner for access.`);
}

function isMutationContext(ctx: QueryCtx | MutationCtx): ctx is MutationCtx {
  return typeof (ctx.db as Partial<MutationCtx["db"]>).insert === "function";
}

/** Throws unless the caller is the Owner. Used for shop-wide customisation (custom fields, dropdown lists). */
export function requireOwner(auth: AuthContext) {
  if (auth.role !== "owner") {
    throw new ConvexError("Only the Owner can change this setting");
  }
}

/** Throws unless the caller's role is one of `allowed`. Owner/admin always pass. */
export function requireRole(auth: AuthContext, allowed: Role[]) {
  if (auth.full) return;
  if (!allowed.includes(auth.role)) {
    throw new ConvexError(`Role '${auth.role}' is not permitted to perform this action`);
  }
}

/** Whether the login may see an item's purchase price (cost). */
export function canViewCost(auth: Pick<AuthContext, "full" | "permissions">) {
  return auth.full || canSeeCost(auth.permissions);
}

/** Only the Owner or an Admin may bill an item at a price other than its saved selling price. */
export function canOverridePrice(role: Role) {
  return role === "owner" || role === "admin";
}
