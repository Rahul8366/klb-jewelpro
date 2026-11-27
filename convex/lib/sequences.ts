import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export async function resolveBranchId(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  preferred?: Id<"branches">,
) {
  if (preferred) {
    const branch = await ctx.db.get(preferred);
    if (!branch || branch.deletedAt || branch.organizationId !== organizationId) throw new Error("Branch is unavailable. Restore the branch or select an active branch.");
    return preferred;
  }
  const branch = await ctx.db
    .query("branches")
    .withIndex("by_org", (q) => q.eq("organizationId", organizationId))
    .filter(q => q.eq(q.field("deletedAt"), undefined))
    .first();
  if (!branch) throw new Error("No branch configured for this organization");
  return branch._id;
}

/** Atomically allocates the next sequential number for a document type — never derived by counting existing rows, which would race under concurrent billing. */
export async function allocateInvoiceNumber(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  branchId: Id<"branches">,
  documentType: string,
  prefix: string,
) {
  const existing = await ctx.db
    .query("invoiceSequences")
    .withIndex("by_org_branch_type", (q) =>
      q.eq("organizationId", organizationId).eq("branchId", branchId).eq("documentType", documentType),
    )
    .filter(q => q.eq(q.field("deletedAt"), undefined))
    .first();

  const nextNumber = existing?.nextNumber ?? 1;
  if (existing) {
    await ctx.db.patch(existing._id, { nextNumber: nextNumber + 1 });
  } else {
    await ctx.db.insert("invoiceSequences", {
      organizationId,
      branchId,
      documentType,
      prefix,
      nextNumber: nextNumber + 1,
    });
  }
  return `${prefix}${String(nextNumber).padStart(4, "0")}`;
}

/**
 * The next serial number after the highest one a live document already has
 * ("0007" after "0006"). Deleted documents don't count, so deleting the last
 * bill gives its number to the next bill and the series stays unbroken.
 * Mutations run serialised, so two bills saved at once never get the same number.
 */
export function nextSerialNumber(liveNumbers: Iterable<string>, prefix: string) {
  let highest = 0;
  const lowerPrefix = prefix.toLowerCase();
  for (const number of liveNumbers) {
    if (!number.toLowerCase().startsWith(lowerPrefix)) continue;
    const digits = number.slice(prefix.length);
    if (/^\d+$/.test(digits) && Number.isSafeInteger(Number(digits))) highest = Math.max(highest, Number(digits));
  }
  return `${prefix}${String(highest + 1).padStart(4, "0")}`;
}
