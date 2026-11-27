/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** Two shops; shop A has an Owner and a Staff member. */
async function fixture() {
  const t = convexTest(schema, modules);
  const d = await t.run(async (ctx) => {
    const ownerA = await ctx.db.insert("users", { name: "Owner A" });
    const staffA = await ctx.db.insert("users", { name: "Staff A" });
    const ownerB = await ctx.db.insert("users", { name: "Owner B" });
    const orgA = await ctx.db.insert("organizations", { name: "Shop A", createdAt: 1 });
    const orgB = await ctx.db.insert("organizations", { name: "Shop B", createdAt: 2 });
    for (const [userId, organizationId, role] of [[ownerA, orgA, "owner"], [staffA, orgA, "staff"], [ownerB, orgB, "owner"]] as const) {
      await ctx.db.insert("branches", { organizationId, name: "Main", isDefault: true, createdAt: 1 });
      await ctx.db.insert("memberships", { userId, organizationId, role, status: "active", createdAt: 1 });
      await ctx.db.insert("currentOrganizations", { userId, organizationId, updatedAt: 1 });
    }
    return { ownerA, staffA, ownerB };
  });
  return {
    t,
    a: t.withIdentity({ subject: `${d.ownerA}|s` }),
    staff: t.withIdentity({ subject: `${d.staffA}|s` }),
    b: t.withIdentity({ subject: `${d.ownerB}|s` }),
  };
}

const DAY = Date.UTC(2026, 10, 22);
const salary = {
  kind: "salary" as const,
  title: "November Salary Details",
  content: "Remaining salary will be paid next week.",
  category: "Salary",
  tags: ["november", "staff"],
  pinned: false,
  noteDate: DAY,
  employeeName: "Ramesh",
  salaryPaise: 1_800_000,
  paidPaise: 1_000_000,
  paymentDate: DAY,
};
const general = { kind: "general" as const, title: "Call supplier", content: "Ask about the pending gold bar delivery", category: "Supplier Payment", tags: [], pinned: false, noteDate: DAY };

describe("notes", () => {
  it("saves an employee salary note and shows it back", async () => {
    const f = await fixture();
    const id = await f.a.mutation(api.notes.create, salary);
    const [note] = await f.a.query(api.notes.list, {});
    expect(note).toMatchObject({ _id: id, kind: "salary", title: "November Salary Details", employeeName: "Ramesh", salaryPaise: 1_800_000, paidPaise: 1_000_000, paymentDate: DAY, category: "Salary", tags: ["november", "staff"] });
    expect(note.createdAt).toBe(note.updatedAt);
  });

  it("edits, pins (pinned first) and deletes", async () => {
    const f = await fixture();
    const s = await f.a.mutation(api.notes.create, salary);
    const g = await f.a.mutation(api.notes.create, general);
    await f.a.mutation(api.notes.update, { id: s, ...salary, paidPaise: 1_800_000, content: "Paid in full" });
    expect((await f.a.query(api.notes.list, {})).find((n) => n._id === s)).toMatchObject({ paidPaise: 1_800_000, content: "Paid in full" });
    await f.a.mutation(api.notes.setPinned, { id: g, pinned: true });
    await f.a.mutation(api.notes.setPinned, { id: s, pinned: false });
    expect((await f.a.query(api.notes.list, {})).map((n) => n._id)).toEqual([g, s]);
    await f.a.mutation(api.notes.remove, { id: g });
    expect((await f.a.query(api.notes.list, {})).map((n) => n._id)).toEqual([s]);
    await expect(f.a.mutation(api.notes.update, { id: g, ...general })).rejects.toThrow("Note not found");
  });

  it("keeps one shop's notes away from another shop and from staff", async () => {
    const f = await fixture();
    const id = await f.a.mutation(api.notes.create, salary);
    expect(await f.b.query(api.notes.list, {})).toEqual([]);
    await expect(f.b.mutation(api.notes.update, { id, ...salary, title: "x" })).rejects.toThrow("Note not found");
    await expect(f.b.mutation(api.notes.remove, { id })).rejects.toThrow("Note not found");
    await expect(f.staff.query(api.notes.list, {})).rejects.toThrow("cannot view in Notes");
    await expect(f.staff.mutation(api.notes.create, general)).rejects.toThrow();
  });

  it("checks the fields", async () => {
    const f = await fixture();
    await expect(f.a.mutation(api.notes.create, { ...general, title: "  " })).rejects.toThrow("title");
    await expect(f.a.mutation(api.notes.create, { ...salary, employeeName: "" })).rejects.toThrow("employee name");
    await expect(f.a.mutation(api.notes.create, { ...salary, paidPaise: 2_000_000 })).rejects.toThrow("more than the salary");
    await expect(f.a.mutation(api.notes.create, { ...salary, salaryPaise: 0, paidPaise: 0 })).rejects.toThrow("salary amount");
    // A general note drops salary fields; a blank category gets a default.
    const id = await f.a.mutation(api.notes.create, { ...general, category: "", employeeName: "X", salaryPaise: 5 });
    const [saved] = await f.a.query(api.notes.list, {});
    expect(saved).toMatchObject({ _id: id, category: "General" });
    expect([saved.employeeName, saved.salaryPaise]).toEqual([undefined, undefined]);
  });
});
