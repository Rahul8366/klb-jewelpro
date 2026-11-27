import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

/** Shown to a locked login, by the server and on its locked screen. */
export const ACCOUNT_LOCKED_MESSAGE = "Your account is locked. Please contact the owner to unlock it.";

/** The lock on a login, if the Owner / Admin has locked it. */
export async function accountLockOf(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return await ctx.db.query("accountLocks").withIndex("by_user", (q) => q.eq("userId", userId)).first();
}

/** Who a locked login should contact: the company it was locked from, its phone and the owner. */
export async function lockContact(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const lock = await accountLockOf(ctx, userId);
  if (!lock) return null;
  const company = await ctx.db.get(lock.organizationId);
  const owner = await ctx.db.query("memberships").withIndex("by_org", (q) => q.eq("organizationId", lock.organizationId))
    .filter((q) => q.and(q.eq(q.field("role"), "owner"), q.eq(q.field("deletedAt"), undefined))).first();
  const ownerUser = owner ? await ctx.db.get(owner.userId) : null;
  return {
    lockedAt: lock.lockedAt,
    reason: lock.reason ?? "",
    companyName: company?.name ?? "",
    phone: company?.phone ?? "",
    ownerName: ownerUser?.name ?? "the owner",
  };
}
