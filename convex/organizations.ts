import { v } from "convex/values";
import { ACCOUNT_LOCKED_MESSAGE, accountLockOf, lockContact } from "./lib/accountLock";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { requireAuthContext } from "./lib/auth";
import { resolvePermissions, withPrivateAreasClosed } from "./lib/permissions";
import { internal } from "./_generated/api";
import { activeMemberships as membershipsOf, isCompanyHidden, isPrivateSwitchOn, visibleMemberships } from "./lib/hiddenMode";

/**
 * Returns the signed-in user's membership + organization, or null if they
 * aren't attached to one yet (new signup awaiting an administrator to add them).
 */
export const getMyAccess = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    // A locked login opens no company: the app shows "Account locked – contact the owner".
    const locked = await lockContact(ctx, userId);
    if (locked) return { user: await ctx.db.get(userId), membership: null, organization: null, companies: [], locked };
    // A hidden Daily Sales company is neither listed nor opened.
    const memberships = await visibleMemberships(ctx, await membershipsOf(ctx, userId));
    const preference = await ctx.db.query("currentOrganizations")
      .withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").first();
    const membership = memberships.find((item) => item.organizationId === preference?.organizationId) ?? memberships[0];
    if (!membership) return { user: await ctx.db.get(userId), membership: null, organization: null, companies: [] };
    const uniqueMemberships = new Map<string, (typeof memberships)[number]>();
    for (const item of memberships) {
      const key = String(item.organizationId);
      const previous = uniqueMemberships.get(key);
      if (!previous || item._id === membership._id) uniqueMemberships.set(key, item);
    }
    const activeMemberships = await Promise.all([...uniqueMemberships.values()].map(async (item) => {
      const organization = await ctx.db.get(item.organizationId);
      if (!organization || organization.deletedAt) return null;
      return { membershipId: item._id, organizationId: item.organizationId, role: item.role, name: organization.name, companyType: organization.companyType, createdAt: organization.createdAt };
    }));
    const organization = await ctx.db.get(membership.organizationId);
    const user = await ctx.db.get(userId);
    // What this login may view / add / edit / delete per menu (all for Owner / Admin).
    // The Owner's private switch closes Girvi and Notes for every login, the Owner included.
    const resolved = resolvePermissions(membership.role, membership.access);
    const permissions = await isPrivateSwitchOn(ctx, membership.organizationId) ? withPrivateAreasClosed(resolved) : resolved;
    return { user, membership, organization, permissions, companies: activeMemberships.filter((item) => item !== null) };
  },
});

export const selectCompany = mutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in to change companies.");
    if (await accountLockOf(ctx, userId)) throw new Error(ACCOUNT_LOCKED_MESSAGE);
    const membership = await ctx.db.query("memberships")
      .withIndex("by_user_and_org", (q) => q.eq("userId", userId).eq("organizationId", args.organizationId))
      .filter((q) => q.eq(q.field("status"), "active"))
      .filter((q) => q.eq(q.field("deletedAt"), undefined)).first();
    if (!membership || await isCompanyHidden(ctx, await ctx.db.get(args.organizationId))) throw new Error("You do not have access to this company.");
    const preference = await ctx.db.query("currentOrganizations")
      .withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").first();
    if (preference) await ctx.db.patch(preference._id, { organizationId: args.organizationId, updatedAt: Date.now() });
    else await ctx.db.insert("currentOrganizations", { userId, organizationId: args.organizationId, updatedAt: Date.now() });
    return { selected: true };
  },
});

export const createCompany = mutation({
  args: {
    name: v.string(),
    // New companies: "gst" (GST Billing) or "daily_sales" (Retail Billing). Older values still accepted.
    companyType: v.union(v.literal("daily_sales"), v.literal("gst"), v.literal("gst_gold"), v.literal("gst_silver"), v.literal("multipurpose")),
  },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    if (auth.role !== "owner") throw new Error("Only the owner can create a company.");
    const name = args.name.trim();
    if (!name) throw new Error("Enter a company name.");
    if (await ownsCompanyNamed(ctx, auth.userId, name)) throw new Error("You already have a company with this name.");
    const now = Date.now();
    const organizationId = await ctx.db.insert("organizations", {
      name,
      companyType: args.companyType,
      tagline: args.companyType === "daily_sales" ? "Daily Sales" : args.companyType === "multipurpose" ? "GST & Daily Sales" : "GST Billing",
      state: "Karnataka",
      createdAt: now,
    });
    // Made while the Owner's private switch is on: hidden like the Owner's other companies.
    const switchRow = await ctx.db.query("hiddenCompanies").withIndex("by_org", (q) => q.eq("organizationId", auth.organizationId)).first();
    if (switchRow?.hidden) await ctx.db.insert("hiddenCompanies", { organizationId, hidden: true, updatedAt: now });
    const branchId = await ctx.db.insert("branches", { organizationId, name: "Main Branch", isDefault: true, createdAt: now });
    await ctx.db.insert("memberships", { userId: auth.userId, organizationId, branchId, role: "owner", status: "active", createdAt: now });
    const silver = [{ metal: "silver" as const, label: "Silver 999", purityBasisPoints: 9990 }, { metal: "silver" as const, label: "Silver 925", purityBasisPoints: 9250 }];
    const gold = [{ metal: "gold" as const, label: "24K", purityBasisPoints: 9990 }, { metal: "gold" as const, label: "22K", purityBasisPoints: 9160 }, { metal: "gold" as const, label: "18K", purityBasisPoints: 7500 }, { metal: "gold" as const, label: "14K", purityBasisPoints: 5850 }];
    // Both purposes deal in gold and silver; only the old Gold / Silver GST types keep one metal.
    const purities = args.companyType === "gst_silver" ? silver : args.companyType === "gst_gold" ? gold : [...gold, ...silver];
    for (const purity of purities) await ctx.db.insert("metalPurities", { organizationId, ...purity, isActive: true });
    await ctx.db.insert("taxConfigurations", { organizationId, name: "Jewellery GST 3%", cgstBasisPoints: 150, sgstBasisPoints: 150, igstBasisPoints: 300, isActive: true });
    await ctx.db.insert("bankAccounts", { organizationId, name: "Cash in hand", type: "cash", openingBalancePaise: 0, currentBalancePaise: 0, isActive: true, createdAt: now });
    const preference = await ctx.db.query("currentOrganizations")
      .withIndex("by_user", (q) => q.eq("userId", auth.userId)).order("desc").first();
    if (preference) await ctx.db.patch(preference._id, { organizationId, updatedAt: now });
    else await ctx.db.insert("currentOrganizations", { userId: auth.userId, organizationId, updatedAt: now });
    return { organizationId };
  },
});

/**
 * Whether the user already belongs to another company with this name. Only the
 * user's own companies are checked, so other shops' names are never revealed.
 */
async function ownsCompanyNamed(ctx: MutationCtx, userId: Id<"users">, name: string, except?: Id<"organizations">) {
  const memberships = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId))
    .filter((q) => q.eq(q.field("deletedAt"), undefined)).collect();
  for (const m of memberships) {
    if (m.organizationId === except) continue;
    const org = await ctx.db.get(m.organizationId);
    if (org && !org.deletedAt && org.name.trim().toLowerCase() === name.toLowerCase()) return true;
  }
  return false;
}

/** Owner-only company rename. Company records and membership remain unchanged. */
export const renameCompany = mutation({
  args: { organizationId: v.id("organizations"), name: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in to rename a company.");
    const membership = await ctx.db.query("memberships")
      .withIndex("by_user_and_org", (q) => q.eq("userId", userId).eq("organizationId", args.organizationId))
      .filter((q) => q.eq(q.field("status"), "active"))
      .filter((q) => q.eq(q.field("deletedAt"), undefined)).first();
    if (membership?.role !== "owner") throw new Error("Only this company's owner can rename it.");
    const organization = await ctx.db.get(args.organizationId);
    if (!organization || organization.deletedAt) throw new Error("This company is no longer available.");
    const name = args.name.trim();
    if (!name) throw new Error("Enter a company name.");
    if (await ownsCompanyNamed(ctx, userId, name, args.organizationId)) throw new Error("You already have a company with this name.");
    await ctx.db.patch(args.organizationId, { name });
  },
});

/** Soft-delete an owned company; prevent removing the active or final owner workspace. */
export const deleteCompany = mutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in to delete a company.");
    const membership = await ctx.db.query("memberships")
      .withIndex("by_user_and_org", (q) => q.eq("userId", userId).eq("organizationId", args.organizationId))
      .filter((q) => q.eq(q.field("status"), "active"))
      .filter((q) => q.eq(q.field("deletedAt"), undefined)).first();
    if (membership?.role !== "owner") throw new Error("Only this company's owner can delete it.");
    const organization = await ctx.db.get(args.organizationId);
    if (!organization || organization.deletedAt) throw new Error("This company is already unavailable.");
    const current = await ctx.db.query("currentOrganizations").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").first();
    if (current?.organizationId === args.organizationId) throw new Error("Switch to another company before deleting this one.");
    const otherOwned = await ctx.db.query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("status"), "active"))
      .filter((q) => q.eq(q.field("deletedAt"), undefined)).collect();
    const ownerElsewhere = await Promise.all(otherOwned.filter((row) => row.organizationId !== args.organizationId && row.role === "owner")
      .map((row) => ctx.db.get(row.organizationId)));
    if (!ownerElsewhere.some((row) => row && !row.deletedAt)) throw new Error("Keep at least one owned company active before deleting this one.");
    const members = await ctx.db.query("memberships").withIndex("by_org", (q) => q.eq("organizationId", args.organizationId)).collect();
    const now = Date.now();
    await ctx.db.patch(args.organizationId, { deletedAt: now });
    for (const row of members) if (!row.deletedAt) await ctx.db.patch(row._id, { deletedAt: now, status: "disabled" });
    return { deleted: true };
  },
});

/**
 * Idempotent first-run bootstrap: the very first person to sign in becomes
 * the Owner of a freshly created organization. Anyone who signs in after
 * that with no membership is left pending — an Owner/Admin must add them via
 * Settings > Users and Roles (not built in this milestone).
 */
export const ensureBootstrapped = mutation({
  args: {
    organizationName: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ created: boolean; pending?: boolean }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    return await ctx.runMutation(internal.organizationBootstrap.bootstrapFirstOwnerInternal, {
      userId,
      organizationName: args.organizationName,
    });
  },
});

export const getProfile = query({
  args: {},
  handler: async (ctx) => {
    const auth = await requireAuthContext(ctx);
    return await ctx.db.get(auth.organizationId);
  },
});

export const updateProfile = mutation({
  args: {
    name: v.string(),
    legalName: v.optional(v.string()),
    gstin: v.optional(v.string()),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    state: v.optional(v.string()),
    tagline: v.optional(v.string()),
    motto: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "settings", action: "edit" });
    const name = args.name.trim();
    if (!name) throw new Error("Business name is required");

    await ctx.db.patch(auth.organizationId, {
      name,
      legalName: args.legalName?.trim() || undefined,
      gstin: args.gstin?.trim() || undefined,
      address: args.address?.trim() || undefined,
      phone: args.phone?.trim() || undefined,
      state: args.state?.trim() || undefined,
      tagline: args.tagline?.trim() || undefined,
      motto: args.motto?.trim() || undefined,
    });
  },
});

/** Every active company this user belongs to (always includes the current one). */
async function myCompanyIds(ctx: MutationCtx, userId: Id<"users">, current: Id<"organizations">): Promise<Id<"organizations">[]> {
  const memberships = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  const ids = new Set<Id<"organizations">>([current]);
  for (const m of memberships) {
    if (m.status !== "active" || m.deletedAt) continue;
    const org = await ctx.db.get(m.organizationId);
    if (org && !org.deletedAt) ids.add(m.organizationId);
  }
  return [...ids];
}

/** Uploaded file must be an image of at most 5 MB, else it is removed and the save refused. */
async function assertImage(ctx: MutationCtx, storageId: Id<"_storage">) {
  const file = await ctx.db.system.get(storageId);
  if (!file) throw new Error("The upload did not finish. Please try again.");
  if (!file.contentType?.startsWith("image/") || file.size > 5 * 1024 * 1024) {
    await ctx.storage.delete(storageId);
    throw new Error(!file.contentType?.startsWith("image/") ? "Please choose an image file (PNG or JPG)." : "This image is larger than 5 MB. Please choose a smaller image.");
  }
}

export const generateLoginImageUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAuthContext(ctx, { area: "settings", action: "edit" });
    return await ctx.storage.generateUploadUrl();
  },
});

export const setLoginImage = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "settings", action: "edit" });
    await assertImage(ctx, args.storageId);
    // Shown on the sign-in page before anyone picks a company, so every company of this user gets it.
    for (const organizationId of await myCompanyIds(ctx, auth.userId, auth.organizationId)) {
      await ctx.db.patch(organizationId, { loginImageStorageId: args.storageId });
    }
    // Earlier uploads are kept in storage so historical backups can still reference them.
  },
});

/**
 * Public (no auth) — the sign-in page needs this before anyone is logged
 * in. Phase 1 is single-tenant, so "the org's login image" is unambiguous;
 * this would need rethinking if multi-tenant login ever ships.
 */
export const getPublicLoginImageUrl = query({
  args: {},
  handler: async (ctx) => {
    const storageId = await sharedImageId(ctx, "loginImageStorageId");
    return storageId ? await ctx.storage.getUrl(storageId) : null;
  },
});

/**
 * The login background / app icon to show. Signed in: the current company's.
 * Signed out (sign-in page, installed-app manifest): the newest live company
 * that has one — never simply the oldest company, which may be an old test
 * company with no image (uploads then looked like they did nothing).
 */
async function sharedImageId(ctx: QueryCtx, field: "loginImageStorageId" | "appIconStorageId") {
  try {
    const auth = await requireAuthContext(ctx);
    const own = (await ctx.db.get(auth.organizationId))?.[field];
    if (own) return own;
  } catch {
    // Not signed in: fall through to the shop-wide image.
  }
  const org = await ctx.db.query("organizations").order("desc")
    .filter((q) => q.and(q.eq(q.field("deletedAt"), undefined), q.neq(q.field(field), undefined)))
    .first();
  return org?.[field] ?? null;
}

export const generateAppIconUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAuthContext(ctx, { area: "settings", action: "edit" });
    return await ctx.storage.generateUploadUrl();
  },
});

export const setAppIcon = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "settings", action: "edit" });
    await assertImage(ctx, args.storageId);
    // The installed-app icon is read before anyone picks a company, so every company of this user gets it.
    for (const organizationId of await myCompanyIds(ctx, auth.userId, auth.organizationId)) {
      await ctx.db.patch(organizationId, { appIconStorageId: args.storageId });
    }
    // Earlier uploads are kept in storage so historical backups can still reference them.
  },
});

/** Public (no auth) — the installed-app manifest is fetched before anyone is logged in. */
export const getPublicAppIconUrl = query({
  args: {},
  handler: async (ctx) => {
    const storageId = await sharedImageId(ctx, "appIconStorageId");
    return storageId ? await ctx.storage.getUrl(storageId) : null;
  },
});

export const generateInvoiceLogoUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAuthContext(ctx, { area: "settings", action: "edit" });
    return await ctx.storage.generateUploadUrl();
  },
});

export const setInvoiceLogo = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "settings", action: "edit" });
    await assertImage(ctx, args.storageId);
    // Same shop in every company (Daily Sales and GST), so every company of this user gets the logo.
    for (const organizationId of await myCompanyIds(ctx, auth.userId, auth.organizationId)) {
      await ctx.db.patch(organizationId, { invoiceLogoStorageId: args.storageId });
    }
    // Earlier uploads are kept in storage so historical backups can still reference them.
  },
});

export const getInvoiceLogoUrl = query({
  args: {},
  handler: async (ctx) => {
    const auth = await requireAuthContext(ctx);
    const org = await ctx.db.get(auth.organizationId);
    if (!org?.invoiceLogoStorageId) return null;
    return await ctx.storage.getUrl(org.invoiceLogoStorageId);
  },
});

/**
 * One-off data repair: `createCompany` used to always insert a new
 * currentOrganizations row instead of patching an existing one, so any user
 * who created more than one company ended up with duplicates — which broke
 * every single request, since requireAuthContext expected at most one row.
 * Keeps the most recently updated row per user and deletes the rest. Not
 * exposed in the UI — run once via `npx convex run organizations:dedupeCurrentOrganizations`.
 */
export const dedupeCurrentOrganizations = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("currentOrganizations").collect();
    const byUser = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = String(row.userId);
      const list = byUser.get(key) ?? [];
      list.push(row);
      byUser.set(key, list);
    }
    let deleted = 0;
    for (const list of byUser.values()) {
      if (list.length <= 1) continue;
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      for (const row of list.slice(1)) {
        await ctx.db.delete(row._id);
        deleted++;
      }
    }
    return { usersAffected: [...byUser.values()].filter((list) => list.length > 1).length, rowsDeleted: deleted };
  },
});
