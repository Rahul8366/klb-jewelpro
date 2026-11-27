import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * The Owner's private switch hides Daily Sales on every device. While it is on, a
 * Daily Sales company is out of reach: it is not listed, cannot be opened, and a
 * login sitting in it is moved to another company it belongs to.
 */
export async function isCompanyHidden(ctx: QueryCtx | MutationCtx, organization: Doc<"organizations"> | null) {
  if (!organization || organization.companyType !== "daily_sales") return false;
  const row = await ctx.db.query("hiddenCompanies").withIndex("by_org", (q) => q.eq("organizationId", organization._id)).first();
  return row?.hidden === true;
}

/**
 * Whether the Owner's private switch is on for this company. Besides hiding Daily
 * Sales companies, it closes Girvi and Notes (permissions.PRIVATE_AREAS) in every company.
 */
export async function isPrivateSwitchOn(ctx: QueryCtx | MutationCtx, organizationId: Id<"organizations">) {
  const row = await ctx.db.query("hiddenCompanies").withIndex("by_org", (q) => q.eq("organizationId", organizationId)).first();
  return row?.hidden === true;
}

/** Active memberships of a login, oldest first. */
export async function activeMemberships(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return ctx.db.query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .filter((q) => q.eq(q.field("status"), "active"))
    .filter((q) => q.eq(q.field("deletedAt"), undefined))
    .collect();
}

/** The memberships whose company is not hidden right now. */
export async function visibleMemberships(ctx: QueryCtx | MutationCtx, memberships: Doc<"memberships">[]) {
  const visible: Doc<"memberships">[] = [];
  for (const membership of memberships) {
    if (!(await isCompanyHidden(ctx, await ctx.db.get(membership.organizationId)))) visible.push(membership);
  }
  return visible;
}
