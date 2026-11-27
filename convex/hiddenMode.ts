import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { activeMemberships } from "./lib/hiddenMode";

/**
 * The Owner's private switch for Daily Sales. Settings → Companies → a click on
 * the current company's "Current" label asks for the code; the right code turns
 * hiding on or off in every company the Owner owns, on every device at once.
 *
 * Only a PBKDF2 hash of the code lives here, on the server: nothing in the app
 * the browser loads holds it. Wrong tries (or a non-Owner login) lock it for a while.
 */
const CODE_SALT = "a3c898438b1cf28e24b727ceedba7b6e";
const CODE_HASH = "ea771897307f51762c2837ea446ddc86587299e9797f43230f0ee0a56afcf79f";
const ITERATIONS = 210_000;
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60_000;

function hexToBytes(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function hashCode(code: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(CODE_SALT).buffer as ArrayBuffer, iterations: ITERATIONS },
    key,
    256,
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Same answer for a wrong code, a locked switch and a non-Owner login.
 * needsGstCompany: the right code, but hiding would leave the Owner no company to work in.
 */
type Result = { ok: boolean; needsGstCompany?: boolean };

export const toggle = action({
  args: { code: v.string() },
  handler: async (ctx, args): Promise<Result> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { ok: false };
    const state: { locked: boolean; isOwner: boolean } = await ctx.runQuery(internal.hiddenMode.guardState, { userId });
    if (state.locked) return { ok: false };
    const right = /^\d{4,6}$/.test(args.code) && sameText(await hashCode(args.code), CODE_HASH);
    const allowed = right && state.isOwner;
    await ctx.runMutation(internal.hiddenMode.recordAttempt, { userId, success: allowed });
    if (!allowed) return { ok: false };
    const flipped: { hidden: boolean; refused?: boolean } = await ctx.runMutation(internal.hiddenMode.flip, { userId });
    if (flipped.refused) return { ok: false, needsGstCompany: true };
    return { ok: true };
  },
});

export const guardState = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const guard = await ctx.db.query("hiddenModeGuards").withIndex("by_user", (q) => q.eq("userId", args.userId)).first();
    const isOwner = (await activeMemberships(ctx, args.userId)).some((m) => m.role === "owner");
    return { locked: (guard?.lockedUntil ?? 0) > Date.now(), isOwner };
  },
});

export const recordAttempt = internalMutation({
  args: { userId: v.id("users"), success: v.boolean() },
  handler: async (ctx, args) => {
    const guard = await ctx.db.query("hiddenModeGuards").withIndex("by_user", (q) => q.eq("userId", args.userId)).first();
    if (args.success) {
      if (guard) await ctx.db.patch(guard._id, { failedAttempts: 0, lockedUntil: undefined });
      return;
    }
    const failedAttempts = (guard?.failedAttempts ?? 0) + 1;
    const lockedUntil = failedAttempts >= MAX_ATTEMPTS ? Date.now() + LOCKOUT_MS : undefined;
    if (guard) await ctx.db.patch(guard._id, { failedAttempts: lockedUntil ? 0 : failedAttempts, lockedUntil });
    else await ctx.db.insert("hiddenModeGuards", { userId: args.userId, failedAttempts, lockedUntil });
  },
});

/** Turns hiding on (or off) in every company the Owner owns, together. */
export const flip = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const owned = (await activeMemberships(ctx, args.userId)).filter((m) => m.role === "owner");
    const companies = [];
    for (const membership of owned) {
      const organization = await ctx.db.get(membership.organizationId);
      if (organization && !organization.deletedAt) companies.push(organization);
    }
    const rows = await Promise.all(companies.map((company) =>
      ctx.db.query("hiddenCompanies").withIndex("by_org", (q) => q.eq("organizationId", company._id)).first()));
    const hide = !rows.some((row) => row?.hidden);
    // Hiding every company the Owner has would lock the Owner out, switch included.
    if (hide && companies.every((company) => company.companyType === "daily_sales")) return { hidden: false, refused: true };
    const now = Date.now();
    for (const [index, company] of companies.entries()) {
      const row = rows[index];
      if (row) await ctx.db.patch(row._id, { hidden: hide, updatedAt: now });
      else await ctx.db.insert("hiddenCompanies", { organizationId: company._id, hidden: hide, updatedAt: now });
    }
    if (!hide) return { hidden: false };

    // Anyone sitting in a Daily Sales company now hidden moves to another company
    // they belong to, so showing it again later doesn't bring their screen back to it.
    const hiddenIds = new Set<Id<"organizations">>(companies.filter((c) => c.companyType === "daily_sales").map((c) => c._id));
    if (hiddenIds.size) {
      const current = await ctx.db.query("currentOrganizations").collect();
      for (const preference of current) {
        if (!hiddenIds.has(preference.organizationId)) continue;
        const elsewhere = (await activeMemberships(ctx, preference.userId)).find((m) => !hiddenIds.has(m.organizationId));
        if (elsewhere) await ctx.db.patch(preference._id, { organizationId: elsewhere.organizationId, updatedAt: now });
      }
    }
    return { hidden: true };
  },
});
