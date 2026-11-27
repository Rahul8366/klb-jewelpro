/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

describe("Home: purity-wise gold and silver", () => {
  it("shows stock in the boxes and what was sold, per purity", async () => {
    const t = convexTest(schema, modules);
    const d = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { name: "Owner" });
      const org = await ctx.db.insert("organizations", { name: "NRK", companyType: "daily_sales", createdAt: 1 });
      await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
      await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
      const customer = await ctx.db.insert("customers", { organizationId: org, name: "Asha", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
      const chain = await ctx.db.insert("products", { organizationId: org, name: "Chain", unit: "gram", isActive: true, createdAt: 1 });
      const anklet = await ctx.db.insert("products", { organizationId: org, name: "Anklet", unit: "gram", isActive: true, createdAt: 1 });
      const gold22 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9160, isActive: true });
      const silver925 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "silver", label: "Silver 925", purityBasisPoints: 9250, isActive: true });
      return { userId, customer, chain, anklet, gold22, silver925 };
    });
    const owner = t.withIdentity({ subject: `${d.userId}|s` });
    const goldBox = await owner.mutation(api.boxes.createNext, { boxNumber: 1, metal: "gold" });
    const silverBox = await owner.mutation(api.boxes.createNext, { boxNumber: 2, metal: "silver" });
    await owner.mutation(api.boxEntries.add, { boxId: goldBox, productId: d.chain, metalPurityId: d.gold22, grossWeightMg: 20_000, netWeightMg: 19_000, pieces: 2 });
    await owner.mutation(api.boxEntries.add, { boxId: silverBox, productId: d.anklet, metalPurityId: d.silver925, grossWeightMg: 100_000, netWeightMg: 100_000, pieces: 0 });

    await owner.mutation(api.sales.create, {
      customerId: d.customer, isGst: false, discountMode: "none", discountValue: 0, payments: [], idempotencyKey: "s1",
      items: [{ boxId: goldBox, productId: d.chain, metal: "gold", metalPurityId: d.gold22, grossWeightMg: 10_000, netWeightMg: 9_000, pieces: 1, otherDeductionMg: 0, ratePerGramPaise: 600_000, wastageBasisPoints: 0, makingChargePaise: 0, stoneChargePaise: 0 }],
    });

    const rows = await owner.query(api.dashboard.purityOverview, { period: "today" });
    expect(rows.map((r) => r.label)).toEqual(["22K", "Silver 925"]);
    // Gross 10 g left the box; net drops in proportion (19/20 × 10 g = 9.5 g).
    expect(rows[0]).toMatchObject({ metal: "gold", stockGrossMg: 10_000, stockNetMg: 9_500, stockPieces: 1, soldNetMg: 9_000, soldGrossMg: 10_000, soldPieces: 1, soldAmountPaise: 5_400_000, soldBills: 1 });
    expect(rows[1]).toMatchObject({ metal: "silver", stockGrossMg: 100_000, stockNetMg: 100_000, soldNetMg: 0, soldAmountPaise: 0 });
  });
});
