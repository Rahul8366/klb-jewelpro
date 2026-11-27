/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
import { accessFromPermissions, presetForRole, resolvePermissions, withPrivateAreasClosed, type Permissions } from "./lib/permissions";
import { canOpenPath } from "../src/lib/page-access";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** One shop with an Owner and a second login of the given role. */
async function fixture(role: "staff" | "billing_operator" = "staff") {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { name: "Owner" });
    const worker = await ctx.db.insert("users", { name: "Ravi" });
    const org = await ctx.db.insert("organizations", { name: "Shop", createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId: owner, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    const membership = await ctx.db.insert("memberships", { userId: worker, organizationId: org, role, status: "active", createdAt: 1 });
    return { owner, worker, membership };
  });
  return {
    t,
    membership: d.membership,
    owner: t.withIdentity({ subject: `${d.owner}|s` }),
    worker: t.withIdentity({ subject: `${d.worker}|s` }),
  };
}

const none = (): Permissions => accessToPerms([]);
function accessToPerms(ticks: [keyof Permissions, ...("view" | "add" | "edit" | "delete")[]][]): Permissions {
  const base = Object.fromEntries(Object.keys(presetForRole("staff")).map((a) => [a, { view: false, add: false, edit: false, delete: false }])) as Permissions;
  for (const [area, ...actions] of ticks) for (const action of actions) base[area][action] = true;
  return base;
}
const note = { kind: "general" as const, title: "Call supplier", content: "", category: "", tags: [], pinned: false, noteDate: Date.UTC(2026, 10, 22) };
const customer = { name: "Asha", customerType: "cash" as const };

describe("staff access per menu", () => {
  it("lets a login do exactly what is ticked, checked on the server", async () => {
    const f = await fixture();
    await f.owner.mutation(api.memberships.setMemberAccess, { membershipId: f.membership, access: accessFromPermissions(accessToPerms([["notes", "view", "add"]])) });

    const id = await f.worker.mutation(api.notes.create, note);
    expect(await f.worker.query(api.notes.list, {})).toHaveLength(1);
    await expect(f.worker.mutation(api.notes.update, { id, ...note, title: "x" })).rejects.toThrow("cannot edit in Notes");
    await expect(f.worker.mutation(api.notes.remove, { id })).rejects.toThrow("cannot delete in Notes");
    await expect(f.worker.mutation(api.customers.create, customer)).rejects.toThrow("cannot add in Parties");

    // Ticking Edit opens editing straight away.
    await f.owner.mutation(api.memberships.setMemberAccess, { membershipId: f.membership, access: accessFromPermissions(accessToPerms([["notes", "view", "add", "edit"]])) });
    await f.worker.mutation(api.notes.update, { id, ...note, title: "Changed" });

    // No View: the menu's data is closed too.
    await f.owner.mutation(api.memberships.setMemberAccess, { membershipId: f.membership, access: accessFromPermissions(none()) });
    await expect(f.worker.query(api.notes.list, {})).rejects.toThrow("cannot view in Notes");
    await expect(f.worker.mutation(api.notes.create, note)).rejects.toThrow("View-only");
  });

  it("keeps saves closed by default and owner screens for the Owner / Admin", async () => {
    const f = await fixture();
    // Every box ticked still is not Owner / Admin.
    const all = accessToPerms([]);
    for (const rights of Object.values(all)) Object.assign(rights, { view: true, add: true, edit: true, delete: true });
    await f.owner.mutation(api.memberships.setMemberAccess, { membershipId: f.membership, access: accessFromPermissions(all) });
    await f.worker.mutation(api.customers.create, customer);
    await expect(f.worker.mutation(api.memberships.setMemberAccess, { membershipId: f.membership, access: [] })).rejects.toThrow("Only the Owner or Admin");
    // Settings ticked: backup download is allowed, restoring is not.
    await f.worker.query(api.dataManagement.exportBackup, {});
    await expect(f.worker.mutation(api.dataManagement.restore, { json: "{}" })).rejects.toThrow("Only the Owner or Admin");
    await expect(f.worker.query(api.memberships.companyAccess, { membershipId: f.membership })).rejects.toThrow();
  });

  it("cleans the ticks: Add / Edit / Delete switch on View; Home and Reports are view only", async () => {
    const f = await fixture();
    await f.owner.mutation(api.memberships.setMemberAccess, {
      membershipId: f.membership,
      access: [
        { area: "sale", view: false, add: false, edit: false, delete: true },
        { area: "reports", view: true, add: true, edit: true, delete: true },
        { area: "made-up", view: true, add: true, edit: true, delete: true },
      ],
    });
    const member = (await f.owner.query(api.memberships.listMembers, {})).find((m) => m._id === f.membership)!;
    expect(member.permissions.sale).toEqual({ view: true, add: false, edit: false, delete: true });
    expect(member.permissions.reports).toEqual({ view: true, add: false, edit: false, delete: false });
    expect(member.customAccess).toBe(true);
    const saved = await f.t.run((ctx) => ctx.db.get(f.membership));
    expect(saved!.access!.map((a) => a.area)).not.toContain("made-up");
  });

  it("keeps old roles working and turns them into ticks when moved to Staff", async () => {
    const f = await fixture("billing_operator");
    await f.worker.mutation(api.customers.create, customer);
    await expect(f.worker.query(api.notes.list, {})).rejects.toThrow("cannot view in Notes");
    expect((await f.worker.query(api.organizations.getMyAccess, {}))?.permissions?.sale.add).toBe(true);

    await f.owner.mutation(api.memberships.updateMemberRole, { membershipId: f.membership, role: "staff" });
    const saved = await f.t.run((ctx) => ctx.db.get(f.membership));
    expect(saved!.role).toBe("staff");
    expect(resolvePermissions(saved!.role, saved!.access)).toEqual(presetForRole("billing_operator"));
    await expect(f.worker.mutation(api.memberships.updateMemberRole, { membershipId: f.membership, role: "admin" })).rejects.toThrow();
  });

  it("opens only the screens the login may see", () => {
    const perms = accessToPerms([["sale", "view"], ["reports", "view"], ["purchase", "view", "add"]]);
    expect(canOpenPath("/sales/invoices", perms, false)).toBe(true);
    expect(canOpenPath("/sales/new", perms, false)).toBe(false);
    expect(canOpenPath("/purchases/new", perms, false)).toBe(true);
    expect(canOpenPath("/reports/day-book", perms, false)).toBe(true);
    expect(canOpenPath("/reports/gstr-1", perms, false)).toBe(false);
    expect(canOpenPath("/customers", perms, false)).toBe(false);
    expect(canOpenPath("/", perms, false)).toBe(false);
    expect(canOpenPath("/settings/users", presetForRole("admin"), false)).toBe(false);
    expect(canOpenPath("/settings/users", presetForRole("owner"), true)).toBe(true);
    // The private switch closes Girvi and Notes even for the Owner.
    const closed = withPrivateAreasClosed(presetForRole("owner"));
    expect([canOpenPath("/girvi", closed, true), canOpenPath("/notes", closed, true), canOpenPath("/sales/new", closed, true)]).toEqual([false, false, true]);
  });
});

describe("company names stay private between shops", () => {
  it("checks a new company name only against the owner's own companies", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const users = [await ctx.db.insert("users", { name: "A" }), await ctx.db.insert("users", { name: "B" })];
      for (const [i, userId] of users.entries()) {
        const org = await ctx.db.insert("organizations", { name: i === 0 ? "Gold House" : "Other", createdAt: 1 });
        await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
        await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
      }
      return users;
    });
    const a = t.withIdentity({ subject: `${ids[0]}|s` });
    const b = t.withIdentity({ subject: `${ids[1]}|s` });
    // Another shop's name is free to use and is not revealed.
    await b.mutation(api.organizations.createCompany, { name: "Gold House", companyType: "daily_sales" });
    await expect(a.mutation(api.organizations.createCompany, { name: "gold house", companyType: "gst_gold" })).rejects.toThrow("You already have a company with this name");
  });
});
