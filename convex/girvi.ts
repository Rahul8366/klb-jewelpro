import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { appendCashBankEntry } from "./cashBank";
import { requireAuthContext } from "./lib/auth";
import { allocateInvoiceNumber, resolveBranchId } from "./lib/sequences";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const auth = await requireAuthContext(ctx, { area: "girvi", action: "view" });
    return ctx.db
      .query("girviLoans")
      .withIndex("by_org", (q) => q.eq("organizationId", auth.organizationId))
      .order("desc")
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect();
  },
});

export const getPrintData = query({
  args: { id: v.id("girviLoans") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "girvi", action: "view" });
    const loan = await ctx.db.get(args.id);
    if (!loan || loan.deletedAt || loan.organizationId !== auth.organizationId) throw new Error("Girvi ticket not found in this company.");
    const organization = await ctx.db.get(auth.organizationId);
    const logoUrl = organization?.invoiceLogoStorageId ? await ctx.storage.getUrl(organization.invoiceLogoStorageId) : null;
    const receipts = await ctx.db.query("girviReceipts").withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .filter((q) => q.eq(q.field("deletedAt"), undefined)).collect();
    return { loan, organization, logoUrl, receipts };
  },
});
export const create = mutation({
  args: {
    // Optional: no account -> the loan is not recorded in Cash & Bank.
    accountId: v.optional(v.id("bankAccounts")),
    // Optional: blank -> the next serial ticket number (0001, 0002, ...).
    ticketNumber: v.optional(v.string()),
    customerName: v.optional(v.string()),
    phone: v.optional(v.string()),
    metal: v.union(v.literal("gold"), v.literal("silver")),
    description: v.string(),
    weightMg: v.number(), // 0 = not weighed (pieces only)
    pieceCount: v.optional(v.number()),
    principalPaise: v.number(),
    monthlyInterestBasisPoints: v.number(),
    issuedAt: v.optional(v.number()), // blank -> now
    dueAt: v.number(),
    storageLocation: v.string(),
  },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "girvi", action: "add" });
    if (!args.description.trim() || !args.storageLocation.trim())
      throw new Error("Item description and storage location are required");
    const issuedAt = args.issuedAt ?? Date.now();
    // Due date is a calendar day: it may be the issue day itself.
    const issuedDayStart = Math.floor((issuedAt + 19_800_000) / 86_400_000) * 86_400_000 - 19_800_000;
    if (
      ![
        args.weightMg,
        args.principalPaise,
        args.monthlyInterestBasisPoints,
        issuedAt,
        args.dueAt,
      ].every(Number.isSafeInteger) ||
      args.weightMg < 0 ||
      (args.pieceCount !== undefined && (!Number.isSafeInteger(args.pieceCount) || args.pieceCount < 1)) ||
      args.principalPaise <= 0 ||
      args.monthlyInterestBasisPoints < 0 ||
      args.monthlyInterestBasisPoints > 10000 ||
      args.dueAt < issuedDayStart ||
      issuedAt > Date.now()
    )
      throw new Error("Check the weight, amount, interest and dates");
    // Weight is optional when the pieces are counted.
    if (args.weightMg === 0 && args.pieceCount === undefined)
      throw new Error("Enter the weight or the piece count");
    const loans = await ctx.db
      .query("girviLoans")
      .withIndex("by_org", (q) => q.eq("organizationId", auth.organizationId))
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect();
    const usedTickets = new Set(loans.map((l) => l.ticketNumber.toLowerCase()));
    let ticketNumber = args.ticketNumber?.trim() ?? "";
    if (!ticketNumber) {
      const branchId = await resolveBranchId(ctx, auth.organizationId, auth.branchId);
      do {
        ticketNumber = await allocateInvoiceNumber(ctx, auth.organizationId, branchId, "girvi_ticket", "");
      } while (usedTickets.has(ticketNumber.toLowerCase()));
    } else if (usedTickets.has(ticketNumber.toLowerCase())) throw new Error("Ticket number already exists");
    if (args.accountId) {
      const account = await ctx.db.get(args.accountId);
      if (
        !account ||
        account.deletedAt ||
        account.organizationId !== auth.organizationId ||
        !account.isActive
      )
        throw new Error("Select an active cash or bank account");
    }
    const id = await ctx.db.insert("girviLoans", {
      ...args,
      ticketNumber,
      customerName: args.customerName?.trim() ?? "",
      phone: args.phone?.trim() ?? "",
      issuedAt,
      organizationId: auth.organizationId,
      status: "active",
      principalRepaidPaise: 0,
      interestReceivedPaise: 0,
      createdByUserId: auth.userId,
      createdAt: Date.now(),
    });
    if (args.accountId)
      await appendCashBankEntry(ctx, auth, {
        accountId: args.accountId,
        sourceTable: "girviLoans",
        sourceId: id,
        description: `Girvi loan issued · ${ticketNumber}`,
        debitPaise: args.principalPaise,
        creditPaise: 0,
      });
    return id;
  },
});
export const receive = mutation({
  args: {
    id: v.id("girviLoans"),
    principalPaise: v.number(),
    interestPaise: v.number(),
    release: v.boolean(),
  },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "girvi", action: "edit" });
    const loan = await ctx.db.get(args.id);
    if (
      !loan ||
      loan.deletedAt ||
      loan.organizationId !== auth.organizationId ||
      loan.status !== "active"
    )
      throw new Error("Active loan not found");
    if (
      ![args.principalPaise, args.interestPaise].every(Number.isSafeInteger) ||
      args.principalPaise < 0 ||
      args.interestPaise < 0 ||
      args.principalPaise + args.interestPaise <= 0 ||
      args.principalPaise > loan.principalPaise - loan.principalRepaidPaise
    )
      throw new Error(
        "Enter a valid repayment within the outstanding principal",
      );
    const repaid = loan.principalRepaidPaise + args.principalPaise;
    if (args.release && repaid !== loan.principalPaise)
      throw new Error("Repay all principal before releasing the metal");
    if (loan.accountId) await appendCashBankEntry(ctx, auth, {
      accountId: loan.accountId,
      sourceTable: "girviLoans",
      sourceId: loan._id,
      description: `Girvi repayment · ${loan.ticketNumber}`,
      debitPaise: 0,
      creditPaise: args.principalPaise + args.interestPaise,
    });
    await ctx.db.insert("girviReceipts", {
      organizationId: auth.organizationId,
      loanId: loan._id,
      principalPaise: args.principalPaise,
      interestPaise: args.interestPaise,
      createdAt: Date.now(),
      createdByUserId: auth.userId,
    });
    await ctx.db.patch(loan._id, {
      principalRepaidPaise: repaid,
      interestReceivedPaise: loan.interestReceivedPaise + args.interestPaise,
      status: args.release ? "released" : "active",
      releasedAt: args.release ? Date.now() : undefined,
    });
  },
});
export const receipts = query({
  args: { id: v.id("girviLoans") },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "girvi", action: "view" });
    const loan = await ctx.db.get(args.id);
    if (!loan || loan.deletedAt || loan.organizationId !== auth.organizationId)
      throw new Error("Not found");
    return ctx.db
      .query("girviReceipts")
      .withIndex("by_loan", (q) => q.eq("loanId", args.id))
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect();
  },
});
export const cancel = mutation({
  args: { id: v.id("girviLoans"), reason: v.string() },
  handler: async (ctx, args) => {
    const auth = await requireAuthContext(ctx, { area: "girvi", action: "delete" });
    const loan = await ctx.db.get(args.id);
    if (
      !loan ||
      loan.deletedAt ||
      loan.organizationId !== auth.organizationId ||
      loan.status !== "active"
    )
      throw new Error("Active loan not found");
    if (!args.reason.trim()) throw new Error("Reason required");
    const receipts = await ctx.db
      .query("girviReceipts")
      .withIndex("by_loan", (q) => q.eq("loanId", args.id))
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .first();
    if (receipts)
      throw new Error(
        "A loan with repayments cannot be deleted. Settle it and release the metal instead.",
      );
    if (loan.accountId) await appendCashBankEntry(ctx, auth, {
      accountId: loan.accountId,
      sourceTable: "girviLoans",
      sourceId: loan._id,
      description: `Girvi loan cancellation · ${loan.ticketNumber}`,
      debitPaise: 0,
      creditPaise: loan.principalPaise,
    });
    await ctx.db.patch(args.id, { status: "cancelled" });
    await ctx.db.insert("auditLogs", {
      organizationId: auth.organizationId,
      userId: auth.userId,
      action: "girvi.cancel",
      entityTable: "girviLoans",
      entityId: args.id,
      metadata: { reason: args.reason },
      createdAt: Date.now(),
    });
  },
});
