import { v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal, api } from "./_generated/api";
import { createAccount, modifyAccountCredentials } from "@convex-dev/auth/server";
import { requireAuthContext, requireRole } from "./lib/auth";
import { ROLES } from "./schema";
import type { Id } from "./_generated/dataModel";
import { accessFromPermissions, isFullRole, permissionsFromAccess, resolvePermissions, type AreaAccess } from "./lib/permissions";
import { activeMemberships, isCompanyHidden } from "./lib/hiddenMode";
import { accountLockOf } from "./lib/accountLock";
import type { MutationCtx, QueryCtx } from "./_generated/server";

const accessValidator = v.array(v.object({ area: v.string(), view: v.boolean(), add: v.boolean(), edit: v.boolean(), delete: v.boolean() }));
/** Keeps known menus only; Add / Edit / Delete switch on View. */
const cleanAccess = (access: AreaAccess[]) => accessFromPermissions(permissionsFromAccess(access));

export const listMembers = query({
  args: {},
  handler: async (ctx) => {
    const auth = await requireAuthContext(ctx);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("organizationId", auth.organizationId))
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect();

    return await Promise.all(
      memberships.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        return {
          _id: m._id,
          userId: m.userId,
          name: user?.name ?? user?.email ?? "Unknown",
          email: user?.email,
          role: m.role,
          status: m.status,
          // Locked by the Owner / Admin (older logins: switched off here). Locked logins cannot sign in anywhere.
          locked: m.status === "disabled" || (await accountLockOf(ctx, m.userId)) !== null,
          permissions: resolvePermissions(m.role, m.access),
          customAccess: m.access !== undefined,
          createdAt: m.createdAt,
        };
      }),
    );
  },
});

export const updateMemberRole = mutation({
  args: { membershipId: v.id("memberships"), role: ROLES },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    requireRole(auth, []);
    const membership = await ctx.db.get(args.membershipId);
    if (!membership || membership.deletedAt || membership.organizationId !== auth.organizationId) throw new Error("Not found");
    if (membership.userId === auth.userId) throw new Error("You cannot change your own role");
    if ((args.role === "owner" || membership.role === "owner") && auth.role !== "owner") throw new Error("Only the Owner can give or take Owner access");
    // Moving to Staff keeps what the login could do so far, as ticked boxes.
    const access = args.role === "staff" && membership.access === undefined ? accessFromPermissions(resolvePermissions(membership.role, undefined)) : membership.access;
    await ctx.db.patch(args.membershipId, { role: args.role, access });
  },
});

/** Owner / Admin ticks what a staff login can view, add, edit and delete in each menu. */
export const setMemberAccess = mutation({
  args: { membershipId: v.id("memberships"), access: accessValidator },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    requireRole(auth, []);
    const membership = await ctx.db.get(args.membershipId);
    if (!membership || membership.deletedAt || membership.organizationId !== auth.organizationId) throw new Error("Not found");
    if (membership.userId === auth.userId) throw new Error("You cannot change your own access");
    if (membership.role === "owner" || membership.role === "admin") throw new Error("Owner and Admin always have full access. Change the role to Staff first.");
    await ctx.db.patch(args.membershipId, { role: "staff", access: cleanAccess(args.access) });
  },
});

export const setMemberStatus = mutation({
  args: { membershipId: v.id("memberships"), status: v.union(v.literal("active"), v.literal("disabled")) },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    requireRole(auth, []);
    const membership = await ctx.db.get(args.membershipId);
    if (!membership || membership.deletedAt || membership.organizationId !== auth.organizationId) throw new Error("Not found");
    if (membership.userId === auth.userId) throw new Error("You cannot disable your own access");
    await ctx.db.patch(args.membershipId, { status: args.status });
  },
});

export const removeMember = mutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx);
    requireRole(auth, []);
    const membership = await ctx.db.get(args.membershipId);
    if (!membership || membership.deletedAt || membership.organizationId !== auth.organizationId) throw new Error("Not found");
    if (membership.userId === auth.userId) throw new Error("You cannot remove your own access");
    if (membership.role === "owner") throw new Error("Cannot remove an Owner — change their role first");
    await ctx.db.patch(args.membershipId, { deletedAt: Date.now(), status: "disabled" });
  },
});

/** Trusted internal insert — only ever called by createStaffAccount after it has already verified the caller is Owner/Admin. Never exposed directly to the client. */
export const insertMembershipInternal = internalMutation({
  args: {
    userId: v.id("users"),
    organizationId: v.id("organizations"),
    branchId: v.optional(v.id("branches")),
    role: ROLES,
    access: v.optional(accessValidator),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("memberships", {
      userId: args.userId,
      organizationId: args.organizationId,
      branchId: args.branchId,
      role: args.role,
      access: args.role === "owner" || args.role === "admin" || !args.access ? undefined : cleanAccess(args.access),
      status: "active",
      createdAt: Date.now(),
    });
  },
});

/**
 * Lets an Owner/Admin create a ready-to-use staff login (email + password +
 * role) directly — no self-signup round trip. Uses @convex-dev/auth's
 * createAccount, which creates the user+credential pair without starting a
 * session for whoever calls it (so the admin stays logged in as themself).
 */
export const createStaffAccount = action({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.string(),
    role: ROLES,
    /** Staff: what the login can view, add, edit and delete per menu. */
    access: v.optional(accessValidator),
  },
  handler: async (ctx, args): Promise<{ userId: Id<"users"> }> => {
    const access = await ctx.runQuery(api.organizations.getMyAccess);
    if (!access?.membership || (access.membership.role !== "owner" && access.membership.role !== "admin")) {
      throw new Error("Only an Owner/Admin can create staff logins");
    }
    const email = args.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address");
    if (args.password.length < 8) throw new Error("Password must be at least 8 characters");
    const name = args.name.trim();
    if (!name) throw new Error("Name is required");

    const { user } = await createAccount(ctx, {
      provider: "password",
      account: { id: email, secret: args.password },
      profile: { email, name },
    });

    await ctx.runMutation(internal.memberships.insertMembershipInternal, {
      userId: user._id,
      organizationId: access.membership.organizationId,
      branchId: access.membership.branchId,
      role: args.role,
      access: args.access,
    });

    return { userId: user._id };
  },
});

export const getMembershipEmailInternal = internalQuery({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args) => {
    const membership = await ctx.db.get(args.membershipId);
    if (!membership) return null;
    const user = await ctx.db.get(membership.userId);
    return { organizationId: membership.organizationId, email: user?.email, role: membership.role, userId: membership.userId, deleted: membership.deletedAt !== undefined };
  },
});

/** Owner/Admin resets a staff member's password directly — no email-reset flow needed for an internal shop tool. */
export const resetMemberPassword = action({
  args: { membershipId: v.id("memberships"), newPassword: v.string() },
  handler: async (ctx, args) => {
    const access = await ctx.runQuery(api.organizations.getMyAccess);
    if (!access?.membership || (access.membership.role !== "owner" && access.membership.role !== "admin")) {
      throw new Error("Only an Owner/Admin can reset passwords");
    }
    if (args.newPassword.length < 8) throw new Error("Password must be at least 8 characters");

    const target = await ctx.runQuery(internal.memberships.getMembershipEmailInternal, {
      membershipId: args.membershipId,
    });
    if (!target || target.organizationId !== access.membership.organizationId || !target.email) {
      throw new Error("Member not found");
    }
    // The Owner changes their own password in Settings; an Admin's password only the Owner resets.
    if (target.role === "owner") throw new Error("The Owner's password can only be changed by the Owner.");
    if (target.role === "admin" && access.membership.role !== "owner") throw new Error("Only the Owner can reset an Admin's password.");

    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: target.email, secret: args.newPassword },
    });
  },
});

/** Allows an authenticated Owner to change only their own password. */
export const changeOwnerPassword = action({
  args: { newPassword: v.string() },
  handler: async (ctx, args) => {
    const access = await ctx.runQuery(api.organizations.getMyAccess);
    if (access?.membership?.role !== "owner" || !access.user?.email) {
      throw new Error("Only the signed-in Owner can change this password.");
    }
    if (args.newPassword.length < 8) throw new Error("Use at least 8 characters for the new password.");
    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: access.user.email, secret: args.newPassword },
    });
  },
});

/**
 * Companies the Owner / Admin manages (full role there, live, not hidden by the
 * private switch), oldest first. A hidden Retail company is not offered: while
 * it is hidden nobody, staff included, can open it.
 */
async function managedCompanies(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const companies = [];
  const seen = new Set<string>();
  for (const membership of await activeMemberships(ctx, userId)) {
    if (!isFullRole(membership.role) || seen.has(String(membership.organizationId))) continue;
    const organization = await ctx.db.get(membership.organizationId);
    if (!organization || organization.deletedAt || await isCompanyHidden(ctx, organization)) continue;
    seen.add(String(membership.organizationId));
    companies.push(organization);
  }
  return companies.sort((a, b) => a.createdAt - b.createdAt);
}

/** The login's live (not removed) membership in a company. */
async function liveMembership(ctx: QueryCtx | MutationCtx, userId: Id<"users">, organizationId: Id<"organizations">) {
  return ctx.db.query("memberships")
    .withIndex("by_user_and_org", (q) => q.eq("userId", userId).eq("organizationId", organizationId))
    .filter((q) => q.eq(q.field("deletedAt"), undefined))
    .first();
}

/** A login the Owner / Admin may manage: a member of the company they are working in. */
async function assertManagedLogin(ctx: QueryCtx | MutationCtx, membershipId: Id<"memberships">) {
  const auth = await requireAuthContext(ctx);
  requireRole(auth, []);
  const membership = await ctx.db.get(membershipId);
  if (!membership || membership.deletedAt || membership.organizationId !== auth.organizationId) throw new Error("Not found");
  if (membership.userId === auth.userId) throw new Error("You cannot change your own access");
  return { auth, userId: membership.userId };
}

/**
 * Settings → Users → Access: every company the Owner manages (GST Billing,
 * Retail Billing…), whether this login can open it, and what it may do there.
 */
export const companyAccess = query({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args) => {
    const { auth, userId } = await assertManagedLogin(ctx, args.membershipId);
    const companies = await managedCompanies(ctx, auth.userId);
    return await Promise.all(companies.map(async (company) => {
      const membership = await liveMembership(ctx, userId, company._id);
      return {
        organizationId: company._id,
        name: company.name,
        companyType: company.companyType,
        current: company._id === auth.organizationId,
        enabled: membership?.status === "active",
        /** Owner / Admin in that company: always everything, not changed here. */
        full: membership ? isFullRole(membership.role) : false,
        permissions: resolvePermissions(membership?.role ?? "staff", membership ? membership.access : []),
      };
    }));
  },
});

/**
 * Saves which companies a staff login can open and its View / Add / Edit / Delete
 * ticks in each. Unticking a company takes the login out of it; ticking adds it
 * (in that company's main branch). The login's own company is set here too.
 */
export const setCompanyAccess = mutation({
  args: {
    membershipId: v.id("memberships"),
    companies: v.array(v.object({ organizationId: v.id("organizations"), enabled: v.boolean(), access: accessValidator })),
  },
  handler: async (ctx, args) => {
    const { auth, userId } = await assertManagedLogin(ctx, args.membershipId);
    const managed = new Map((await managedCompanies(ctx, auth.userId)).map((company) => [String(company._id), company]));
    const now = Date.now();
    for (const entry of args.companies) {
      if (!managed.has(String(entry.organizationId))) throw new Error("You can only give access to your own companies.");
      const existing = await liveMembership(ctx, userId, entry.organizationId);
      // Owner / Admin there keep full access: change their role on that company's Users page.
      if (existing && isFullRole(existing.role)) continue;
      const access = cleanAccess(entry.access);
      if (entry.enabled) {
        if (existing) await ctx.db.patch(existing._id, { role: "staff", access, status: "active" });
        else {
          const branch = await ctx.db.query("branches").withIndex("by_org", (q) => q.eq("organizationId", entry.organizationId))
            .filter((q) => q.eq(q.field("deletedAt"), undefined)).first();
          await ctx.db.insert("memberships", { userId, organizationId: entry.organizationId, branchId: branch?._id, role: "staff", access, status: "active", createdAt: now });
        }
      } else if (existing) {
        await ctx.db.patch(existing._id, { deletedAt: now, status: "disabled" });
      }
    }
    // A login taken out of the company it was working in moves to one it can still open.
    const preference = await ctx.db.query("currentOrganizations").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").first();
    if (preference && !(await liveMembership(ctx, userId, preference.organizationId))) {
      const elsewhere = (await activeMemberships(ctx, userId))[0];
      if (elsewhere) await ctx.db.patch(preference._id, { organizationId: elsewhere.organizationId, updatedAt: now });
    }
  },
});

/**
 * Locks a login: it cannot open any company (every server call is refused)
 * and sees "Account locked – contact the owner" until unlocked. The Owner
 * cannot be locked, nobody can lock themselves, and only the Owner locks an Admin.
 * Called only by appSecurity.lockMemberWithPin, after the caller's passcode is checked.
 */
export const lockMemberInternal = internalMutation({
  args: { membershipId: v.id("memberships"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { auth, userId } = await assertManagedLogin(ctx, args.membershipId);
    const target = (await ctx.db.get(args.membershipId))!;
    if (target.role === "owner") throw new Error("The Owner's login cannot be locked.");
    if (target.role === "admin" && auth.role !== "owner") throw new Error("Only the Owner can lock an Admin.");
    if (await accountLockOf(ctx, userId)) return;
    const now = Date.now();
    await ctx.db.insert("accountLocks", { userId, organizationId: auth.organizationId, lockedByUserId: auth.userId, reason: args.reason?.trim() || undefined, lockedAt: now });
    await ctx.db.insert("auditLogs", { organizationId: auth.organizationId, userId: auth.userId, action: "member.lock", entityTable: "memberships", entityId: args.membershipId, metadata: { reason: args.reason ?? "" }, createdAt: now });
  },
});

/** Unlocks a login: removes the lock and switches its access in this shop's companies back on (after the passcode check). */
export const unlockMemberInternal = internalMutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args) => {
    const { auth, userId } = await assertManagedLogin(ctx, args.membershipId);
    const target = (await ctx.db.get(args.membershipId))!;
    if (target.role === "admin" && auth.role !== "owner") throw new Error("Only the Owner can unlock an Admin.");
    for (const lock of await ctx.db.query("accountLocks").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(lock._id);
    // Logins switched off with the old Active switch come back too (only in companies this Owner manages).
    const managed = new Set((await managedCompanies(ctx, auth.userId)).map((c) => String(c._id)));
    const memberships = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
    for (const m of memberships) {
      if (m.deletedAt === undefined && m.status === "disabled" && managed.has(String(m.organizationId))) await ctx.db.patch(m._id, { status: "active" });
    }
    await ctx.db.insert("auditLogs", { organizationId: auth.organizationId, userId: auth.userId, action: "member.unlock", entityTable: "memberships", entityId: args.membershipId, createdAt: Date.now() });
  },
});
