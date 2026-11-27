import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAuthContext, type AuthContext } from "./lib/auth";

/**
 * Notes: general business notes and employee salary records.
 * Every note belongs to the signed-in company; only its Owner / Admin can see or change them
 * (salary details are private), the same rule as Girvi.
 */

const noteFields = {
  kind: v.union(v.literal("general"), v.literal("salary")),
  title: v.string(),
  content: v.string(),
  category: v.string(),
  tags: v.array(v.string()),
  pinned: v.boolean(),
  noteDate: v.number(),
  employeeName: v.optional(v.string()),
  salaryPaise: v.optional(v.number()),
  paidPaise: v.optional(v.number()),
  paymentDate: v.optional(v.number()),
};

type NoteInput = {
  kind: "general" | "salary";
  title: string;
  content: string;
  category: string;
  tags: string[];
  pinned: boolean;
  noteDate: number;
  employeeName?: string;
  salaryPaise?: number;
  paidPaise?: number;
  paymentDate?: number;
};

function fail(message: string): never {
  throw new ConvexError(message);
}

/** Trims and checks a note; returns the fields to store. */
function cleanNote(input: NoteInput) {
  const title = input.title.trim();
  const content = input.content.trim();
  const category = input.category.trim() || (input.kind === "salary" ? "Salary" : "General");
  if (!title) fail("Enter a title for the note");
  if (title.length > 120) fail("Title can be at most 120 characters");
  if (content.length > 5000) fail("Note text can be at most 5000 characters");
  if (category.length > 40) fail("Category can be at most 40 characters");
  const tags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))];
  if (tags.length > 10) fail("At most 10 tags");
  if (tags.some((t) => t.length > 30)) fail("A tag can be at most 30 characters");
  if (!Number.isSafeInteger(input.noteDate) || input.noteDate <= 0) fail("Enter a valid date");

  if (input.kind === "general") {
    return { kind: input.kind, title, content, category, tags, pinned: input.pinned, noteDate: input.noteDate,
      employeeName: undefined, salaryPaise: undefined, paidPaise: undefined, paymentDate: undefined };
  }

  const employeeName = input.employeeName?.trim() ?? "";
  if (!employeeName) fail("Enter the employee name");
  if (employeeName.length > 80) fail("Employee name can be at most 80 characters");
  const salaryPaise = input.salaryPaise ?? 0;
  const paidPaise = input.paidPaise ?? 0;
  for (const amount of [salaryPaise, paidPaise]) {
    if (!Number.isSafeInteger(amount) || amount < 0) fail("Amounts must be zero or more");
  }
  if (salaryPaise <= 0) fail("Enter the salary amount");
  if (paidPaise > salaryPaise) fail("Paid amount cannot be more than the salary amount");
  if (input.paymentDate !== undefined && (!Number.isSafeInteger(input.paymentDate) || input.paymentDate <= 0)) fail("Enter a valid payment date");
  return { kind: input.kind, title, content, category, tags, pinned: input.pinned, noteDate: input.noteDate,
    employeeName, salaryPaise, paidPaise, paymentDate: input.paymentDate };
}

async function ownNote(ctx: MutationCtx, auth: AuthContext, id: Id<"notes">): Promise<Doc<"notes">> {
  const note = await ctx.db.get(id);
  if (!note || note.deletedAt || note.organizationId !== auth.organizationId) fail("Note not found");
  return note;
}

/** All notes of the company: pinned first, then most recently changed. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const auth = await requireAuthContext(ctx, { area: "notes", action: "view" });
    const rows = await ctx.db
      .query("notes")
      .withIndex("by_org", (q) => q.eq("organizationId", auth.organizationId))
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .take(2000);
    return rows.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  },
});

export const create = mutation({
  args: noteFields,
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "notes", action: "add" });
    const now = Date.now();
    return await ctx.db.insert("notes", {
      ...cleanNote(args),
      organizationId: auth.organizationId,
      createdByUserId: auth.userId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: { id: v.id("notes"), ...noteFields },
  handler: async (ctx, { id, ...args }) => {
    const auth = await requireAuthContext(ctx, { area: "notes", action: "edit" });
    await ownNote(ctx, auth, id);
    await ctx.db.patch(id, { ...cleanNote(args), updatedAt: Date.now() });
  },
});

export const setPinned = mutation({
  args: { id: v.id("notes"), pinned: v.boolean() },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "notes", action: "edit" });
    await ownNote(ctx, auth, args.id);
    await ctx.db.patch(args.id, { pinned: args.pinned, updatedAt: Date.now() });
  },
});

/** Deleted notes are hidden (kept with a delete date, like other records). */
export const remove = mutation({
  args: { id: v.id("notes") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "notes", action: "delete" });
    await ownNote(ctx, auth, args.id);
    await ctx.db.patch(args.id, { deletedAt: Date.now() });
  },
});
