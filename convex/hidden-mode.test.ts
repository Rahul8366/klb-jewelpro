/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const CODE = "1968";

/** Owner of a GST company and a Daily Sales company; a staff login works in the Daily Sales one. */
async function fixture() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", { name: "Owner" });
    const staffId = await ctx.db.insert("users", { name: "Staff" });
    const gst = await ctx.db.insert("organizations", { name: "GST shop", companyType: "gst_gold", createdAt: 1 });
    const daily = await ctx.db.insert("organizations", { name: "Daily shop", companyType: "daily_sales", createdAt: 2 });
    for (const org of [gst, daily]) {
      await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
      await ctx.db.insert("memberships", { userId: ownerId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
      await ctx.db.insert("memberships", { userId: staffId, organizationId: org, role: "staff", status: "active", createdAt: 1 });
    }
    for (const userId of [ownerId, staffId]) await ctx.db.insert("currentOrganizations", { userId, organizationId: daily, updatedAt: 1 });
    await ctx.db.insert("customers", { organizationId: daily, name: "Daily customer", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    return { ownerId, staffId, gst, daily };
  });
  return { t, owner: t.withIdentity({ subject: `${d.ownerId}|s` }), staff: t.withIdentity({ subject: `${d.staffId}|s` }), ...d };
}

describe("Owner's private switch for Daily Sales", () => {
  it("hides the Daily Sales company on every login and shows it again with the same code", async () => {
    const f = await fixture();
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.organization?._id).toBe(f.daily);

    expect(await f.owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: true });

    for (const login of [f.owner, f.staff]) {
      const access = await login.query(api.organizations.getMyAccess, {});
      expect(access?.organization?._id).toBe(f.gst);
      expect(access?.companies.map((c) => c.organizationId)).toEqual([f.gst]);
      // Data reads land in the GST company, not the hidden one.
      expect((await login.query(api.customers.list, {})).map((c: { name: string }) => c.name)).not.toContain("Daily customer");
    }
    await expect(f.staff.mutation(api.organizations.selectCompany, { organizationId: f.daily })).rejects.toThrow("do not have access");
    // Nothing sent to the app says a company is hidden.
    expect(JSON.stringify(await f.owner.query(api.organizations.getMyAccess, {}))).not.toMatch(/hidden/i);

    expect(await f.owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: true });
    const shown = await f.staff.query(api.organizations.getMyAccess, {});
    expect(shown?.companies.map((c) => c.organizationId).sort()).toEqual([f.gst, f.daily].sort());
    // Moved out while hidden: the screen stays in the GST company.
    expect(shown?.organization?._id).toBe(f.gst);
  });

  it("refuses a wrong code and a staff login with the same answer", async () => {
    const f = await fixture();
    expect(await f.owner.action(api.hiddenMode.toggle, { code: "1234" })).toEqual({ ok: false });
    expect(await f.staff.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: false });
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.companies).toHaveLength(2);
  });

  it("locks the code after 5 wrong tries, even for the right code", async () => {
    const f = await fixture();
    for (let i = 0; i < 5; i += 1) await f.owner.action(api.hiddenMode.toggle, { code: "0000" });
    expect(await f.owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: false });
    expect((await f.owner.query(api.organizations.getMyAccess, {}))?.companies).toHaveLength(2);
  });

  it("hides a Daily Sales company made while hiding is on", async () => {
    const f = await fixture();
    await f.owner.action(api.hiddenMode.toggle, { code: CODE });
    await f.owner.mutation(api.organizations.createCompany, { name: "Second daily", companyType: "daily_sales" });
    const access = await f.owner.query(api.organizations.getMyAccess, {});
    expect(access?.companies.map((c) => c.name)).toEqual(["GST shop"]);
    expect(access?.organization?._id).toBe(f.gst);
  });
});

const note = (title: string) => ({ kind: "general" as const, title, content: "x", category: "General", tags: [], pinned: false, noteDate: 1 });

describe("Private switch closes Girvi and Notes", () => {
  it("closes Girvi and Notes for every login, the Owner included, and opens them again", async () => {
    const f = await fixture();
    await f.owner.mutation(api.organizations.selectCompany, { organizationId: f.gst });
    await f.owner.mutation(api.notes.create, note("Private"));
    expect(await f.owner.query(api.notes.list, {})).toHaveLength(1);

    await f.owner.action(api.hiddenMode.toggle, { code: CODE });
    for (const [area, call] of [["girvi", () => f.owner.query(api.girvi.list, {})], ["notes", () => f.owner.query(api.notes.list, {})]] as const) {
      await expect(call()).rejects.toThrow("Not found");
      const access = await f.owner.query(api.organizations.getMyAccess, {});
      expect(access?.permissions?.[area]).toEqual({ view: false, add: false, edit: false, delete: false });
    }
    await expect(f.owner.mutation(api.notes.create, note("New"))).rejects.toThrow("Not found");
    // Other menus stay open for the Owner.
    expect((await f.owner.query(api.organizations.getMyAccess, {}))?.permissions?.sale.add).toBe(true);

    await f.owner.action(api.hiddenMode.toggle, { code: CODE });
    expect(await f.owner.query(api.notes.list, {})).toHaveLength(1);
    expect((await f.owner.query(api.organizations.getMyAccess, {}))?.permissions?.girvi.view).toBe(true);
  });
});

describe("First-run setup", () => {
  it("makes no company for a login that no longer exists", async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("users", { name: "Gone" });
      await ctx.db.delete(id);
      return id;
    });
    await t.withIdentity({ subject: `${userId}|s` }).mutation(api.organizations.ensureBootstrapped, {});
    expect(await t.run((ctx) => ctx.db.query("organizations").collect())).toHaveLength(0);
  });
});

describe("Private switch never locks the Owner out", () => {
  it("refuses to hide when the Owner has only Retail Billing companies", async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("users", { name: "Owner" });
      const org = await ctx.db.insert("organizations", { name: "Only retail", companyType: "daily_sales", createdAt: 1 });
      await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
      await ctx.db.insert("memberships", { userId: id, organizationId: org, role: "owner", status: "active", createdAt: 1 });
      return id;
    });
    const owner = t.withIdentity({ subject: `${userId}|s` });
    expect(await owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: false, needsGstCompany: true });
    expect((await owner.query(api.organizations.getMyAccess, {}))?.membership).not.toBeNull();
  });
});

describe("First company", () => {
  it("is GST Billing, so a Retail Billing company added later can be hidden", async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) => ctx.db.insert("users", { name: "First" }));
    const owner = t.withIdentity({ subject: `${userId}|s` });
    await owner.mutation(api.organizations.ensureBootstrapped, {});
    expect((await owner.query(api.organizations.getMyAccess, {}))?.organization?.companyType).toBe("gst");
    await owner.mutation(api.organizations.createCompany, { name: "Retail", companyType: "daily_sales" });
    expect(await owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: true });
    const access = await owner.query(api.organizations.getMyAccess, {});
    expect(access?.companies.map((c) => c.companyType)).toEqual(["gst"]);
  });
});

describe("Owner chooses which companies a staff login can open", () => {
  /** Owner of GST + Retail; staff works only in GST. */
  async function shop() {
    const t = convexTest(schema, modules);
    const d = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert("users", { name: "Owner" });
      const staffId = await ctx.db.insert("users", { name: "Staff" });
      const gst = await ctx.db.insert("organizations", { name: "GST shop", companyType: "gst", createdAt: 1 });
      const retail = await ctx.db.insert("organizations", { name: "Retail shop", companyType: "daily_sales", createdAt: 2 });
      for (const org of [gst, retail]) {
        await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
        await ctx.db.insert("memberships", { userId: ownerId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
      }
      const staffMembership = await ctx.db.insert("memberships", { userId: staffId, organizationId: gst, role: "staff", status: "active", createdAt: 1 });
      await ctx.db.insert("currentOrganizations", { userId: ownerId, organizationId: gst, updatedAt: 1 });
      return { ownerId, staffId, gst, retail, staffMembership };
    });
    return { t, owner: t.withIdentity({ subject: `${d.ownerId}|s` }), staff: t.withIdentity({ subject: `${d.staffId}|s` }), ...d };
  }
  const ticks = (view: boolean, add = false) =>
    (["home", "parties", "items", "sale", "purchase", "boxes", "cashBank", "metalRates", "gst", "reports", "girvi", "notes", "settings"] as const)
      .map((area) => ({ area, view, add: add && area === "sale", edit: false, delete: false }));

  it("opens Retail only when ticked, with its own ticks, and the private switch hides it from staff too", async () => {
    const f = await shop();
    const companies = await f.owner.query(api.memberships.companyAccess, { membershipId: f.staffMembership });
    expect(companies.map((c) => [c.name, c.enabled])).toEqual([["GST shop", true], ["Retail shop", false]]);
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.companies.map((c) => c.name)).toEqual(["GST shop"]);

    // GST: view only. Retail: view everything and add sales.
    await f.owner.mutation(api.memberships.setCompanyAccess, {
      membershipId: f.staffMembership,
      companies: [{ organizationId: f.gst, enabled: true, access: ticks(true) }, { organizationId: f.retail, enabled: true, access: ticks(true, true) }],
    });
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.companies.map((c) => c.name)).toEqual(["GST shop", "Retail shop"]);
    await f.staff.mutation(api.organizations.selectCompany, { organizationId: f.retail });
    const inRetail = await f.staff.query(api.organizations.getMyAccess, {});
    expect(inRetail?.organization?._id).toBe(f.retail);
    expect(inRetail?.permissions?.sale).toMatchObject({ view: true, add: true, edit: false });

    // Owner hides Retail: gone for staff as well, and the Owner cannot give access to it while hidden.
    expect(await f.owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: true });
    const hidden = await f.staff.query(api.organizations.getMyAccess, {});
    expect(hidden?.companies.map((c) => c.name)).toEqual(["GST shop"]);
    expect(hidden?.organization?._id).toBe(f.gst);
    expect((await f.owner.query(api.memberships.companyAccess, { membershipId: f.staffMembership })).map((c) => c.name)).toEqual(["GST shop"]);
    await expect(f.owner.mutation(api.memberships.setCompanyAccess, {
      membershipId: f.staffMembership, companies: [{ organizationId: f.retail, enabled: true, access: ticks(true) }],
    })).rejects.toThrow("only give access to your own companies");

    // Shown again: back for the staff login that was given it.
    expect(await f.owner.action(api.hiddenMode.toggle, { code: CODE })).toEqual({ ok: true });
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.companies.map((c) => c.name)).toEqual(["GST shop", "Retail shop"]);

    // Unticked: staff can no longer open Retail.
    await f.owner.mutation(api.memberships.setCompanyAccess, {
      membershipId: f.staffMembership, companies: [{ organizationId: f.retail, enabled: false, access: ticks(false) }],
    });
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.companies.map((c) => c.name)).toEqual(["GST shop"]);
  });

  it("a staff login cannot change company access", async () => {
    const f = await shop();
    await expect(f.staff.query(api.memberships.companyAccess, { membershipId: f.staffMembership })).rejects.toThrow();
    await expect(f.staff.mutation(api.memberships.setCompanyAccess, {
      membershipId: f.staffMembership, companies: [{ organizationId: f.retail, enabled: true, access: ticks(true) }],
    })).rejects.toThrow();
  });
});
