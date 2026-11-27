/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** A shop (two companies) with an Owner, an Admin and a staff login in both companies. */
async function fixture() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { name: "Owner" });
    const admin = await ctx.db.insert("users", { name: "Manager" });
    const staff = await ctx.db.insert("users", { name: "Ravi" });
    const gst = await ctx.db.insert("organizations", { name: "Shop GST", phone: "99999 11111", createdAt: 1 });
    const retail = await ctx.db.insert("organizations", { name: "Shop Retail", createdAt: 2 });
    for (const org of [gst, retail]) {
      await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
      await ctx.db.insert("memberships", { userId: owner, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    }
    const ownerM = (await ctx.db.query("memberships").withIndex("by_user_and_org", (q) => q.eq("userId", owner).eq("organizationId", gst)).first())!._id;
    const adminM = await ctx.db.insert("memberships", { userId: admin, organizationId: gst, role: "admin", status: "active", createdAt: 1 });
    const staffM = await ctx.db.insert("memberships", { userId: staff, organizationId: gst, role: "staff", status: "active", createdAt: 1 });
    await ctx.db.insert("memberships", { userId: staff, organizationId: retail, role: "staff", status: "active", createdAt: 1 });
    await ctx.db.insert("currentOrganizations", { userId: owner, organizationId: gst, updatedAt: 1 });
    await ctx.db.insert("currentOrganizations", { userId: admin, organizationId: gst, updatedAt: 1 });
    return { ownerM, adminM, staffM, retail };
  });
  const login = async (id: typeof d.ownerM) => t.withIdentity({ subject: `${(await t.run((ctx) => ctx.db.get(id)))!.userId}|s` });
  const owner = await login(d.ownerM);
  const admin = await login(d.adminM);
  await owner.action(api.appSecurity.setMyAppPin, { pin: PIN });
  await admin.action(api.appSecurity.setMyAppPin, { pin: PIN });
  // A second Admin who never set a passcode.
  const owner2Id = await t.run(async (ctx) => {
    const user = await ctx.db.insert("users", { name: "New admin" });
    const gst = (await ctx.db.get(d.ownerM))!.organizationId;
    await ctx.db.insert("memberships", { userId: user, organizationId: gst, role: "admin", status: "active", createdAt: 1 });
    await ctx.db.insert("currentOrganizations", { userId: user, organizationId: gst, updatedAt: 1 });
    return user;
  });
  return { ...d, owner, admin, staff: await login(d.staffM), owner2: t.withIdentity({ subject: `${owner2Id}|s` }) };
}

type Login = Awaited<ReturnType<typeof fixture>>["owner"];
const PIN = "4321";
const lock = (who: Login, membershipId: Awaited<ReturnType<typeof fixture>>["staffM"], extra: { reason?: string; pin?: string } = {}) =>
  who.action(api.appSecurity.lockMemberWithPin, { membershipId, pin: extra.pin ?? PIN, lock: true, reason: extra.reason }).then((r) => {
    if (!r.done) throw new Error(`not done: ${JSON.stringify(r)}`);
  });
const unlock = (who: Login, membershipId: Awaited<ReturnType<typeof fixture>>["staffM"]) =>
  who.action(api.appSecurity.lockMemberWithPin, { membershipId, pin: PIN, lock: false }).then((r) => {
    if (!r.done) throw new Error(`not done: ${JSON.stringify(r)}`);
  });

describe("lock and unlock a staff login", () => {
  it("a locked login reaches nothing in any company and sees who to contact; unlock restores it", async () => {
    const f = await fixture();
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.membership).not.toBeNull();

    await lock(f.owner, f.staffM, { reason: "On leave" });

    const access = await f.staff.query(api.organizations.getMyAccess, {});
    expect(access?.membership).toBeNull();
    expect(access && "locked" in access && access.locked).toMatchObject({ companyName: "Shop GST", phone: "99999 11111", ownerName: "Owner", reason: "On leave" });
    // Every server call is refused, in every company the login belongs to.
    await expect(f.staff.query(api.partyReports.allParties, {})).rejects.toThrow(/locked/i);
    await expect(f.staff.mutation(api.organizations.selectCompany, { organizationId: f.retail })).rejects.toThrow(/locked/i);
    expect((await f.owner.query(api.memberships.listMembers, {})).find((m) => m._id === f.staffM)?.locked).toBe(true);

    await unlock(f.owner, f.staffM);
    expect((await f.staff.query(api.organizations.getMyAccess, {}))?.membership).not.toBeNull();
    await expect(f.staff.query(api.partyReports.allParties, {})).resolves.toBeDefined();
    expect((await f.owner.query(api.memberships.listMembers, {})).find((m) => m._id === f.staffM)?.locked).toBe(false);
  });

  it("the Owner cannot be locked, nobody locks themselves, and only the Owner locks an Admin", async () => {
    const f = await fixture();
    await expect(lock(f.admin, f.ownerM)).rejects.toThrow(/Owner/);
    await expect(lock(f.owner, f.ownerM)).rejects.toThrow();
    await lock(f.owner, f.adminM);
    await expect(f.admin.query(api.partyReports.allParties, {})).rejects.toThrow(/locked/i);
    await unlock(f.owner, f.adminM);
    // An Admin may lock staff; a locked staff login cannot unlock itself.
    await lock(f.admin, f.staffM);
    await expect(unlock(f.staff, f.staffM)).rejects.toThrow();
  });

  it("needs the right passcode: a wrong one changes nothing, and no passcode set means set one first", async () => {
    const f = await fixture();
    expect(await f.owner.action(api.appSecurity.lockMemberWithPin, { membershipId: f.staffM, pin: "0000", lock: true })).toEqual({ done: false });
    expect((await f.owner.query(api.memberships.listMembers, {})).find((m) => m._id === f.staffM)?.locked).toBe(false);
    expect(await f.owner2.action(api.appSecurity.lockMemberWithPin, { membershipId: f.staffM, pin: PIN, lock: true })).toEqual({ done: false, noPasscode: true });
  });

  it("unlocking also brings back a login switched off with the old Active switch", async () => {
    const f = await fixture();
    await f.owner.mutation(api.memberships.setMemberStatus, { membershipId: f.staffM, status: "disabled" });
    expect((await f.owner.query(api.memberships.listMembers, {})).find((m) => m._id === f.staffM)?.locked).toBe(true);
    await unlock(f.owner, f.staffM);
    expect((await f.owner.query(api.memberships.listMembers, {})).find((m) => m._id === f.staffM)).toMatchObject({ locked: false, status: "active" });
  });
});

describe("owner changes a staff passcode", () => {
  it("sets a new passcode the staff member can unlock with, and clears a wrong-try block", async () => {
    const f = await fixture();
    await f.staff.action(api.appSecurity.setMyAppPin, { pin: "1111" });
    for (let i = 0; i < 5; i++) await f.staff.action(api.appSecurity.verifyMyAppPin, { pin: "9999" });
    expect((await f.staff.action(api.appSecurity.verifyMyAppPin, { pin: "1111" })).valid).toBe(false); // blocked

    await f.owner.action(api.appSecurity.setMemberAppPin, { membershipId: f.staffM, newPin: "246810" });
    expect((await f.staff.action(api.appSecurity.verifyMyAppPin, { pin: "1111" })).valid).toBe(false);
    expect((await f.staff.action(api.appSecurity.verifyMyAppPin, { pin: "246810" })).valid).toBe(true);
  });

  it("never the Owner's, an Admin's only by the Owner, staff cannot change anyone's", async () => {
    const f = await fixture();
    await expect(f.admin.action(api.appSecurity.setMemberAppPin, { membershipId: f.ownerM, newPin: "1234" })).rejects.toThrow(/Owner/);
    await expect(f.owner2.action(api.appSecurity.setMemberAppPin, { membershipId: f.adminM, newPin: "1234" })).rejects.toThrow(/Owner/);
    await expect(f.owner.action(api.appSecurity.setMemberAppPin, { membershipId: f.ownerM, newPin: "1234" })).rejects.toThrow(/own passcode/);
    await expect(f.staff.action(api.appSecurity.setMemberAppPin, { membershipId: f.adminM, newPin: "1234" })).rejects.toThrow(/Owner or Admin/);
    await f.owner.action(api.appSecurity.setMemberAppPin, { membershipId: f.adminM, newPin: "1234" });
    await expect(f.owner.action(api.appSecurity.setMemberAppPin, { membershipId: f.staffM, newPin: "12ab" })).rejects.toThrow(/4 to 6/);
  });
});
