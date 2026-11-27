/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** An old test company (created first, no images) plus the shop's Daily Sales and GST companies. */
async function fixture() {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    await ctx.db.insert("organizations", { name: "Audit Verification Org", companyType: "daily_sales", createdAt: 1 });
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const daily = await ctx.db.insert("organizations", { name: "NRK", companyType: "daily_sales", createdAt: 2 });
    const gst = await ctx.db.insert("organizations", { name: "NRK GST", companyType: "gst_gold", createdAt: 3 });
    for (const org of [daily, gst]) {
      await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
      await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    }
    await ctx.db.insert("currentOrganizations", { userId, organizationId: gst, updatedAt: 1 });
    const image = await ctx.storage.store(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }));
    const text = await ctx.storage.store(new Blob(["hello"], { type: "text/plain" }));
    return { userId, daily, gst, image, text };
  });
  const owner = t.withIdentity({ subject: `${data.userId}|s` });
  return { t, owner, ...data };
}

describe("business profile images", () => {
  it("login background and app icon show after upload, even when an older company has none", async () => {
    const f = await fixture();
    await f.owner.mutation(api.organizations.setLoginImage, { storageId: f.image });
    await f.owner.mutation(api.organizations.setAppIcon, { storageId: f.image });
    // Signed in (settings preview) and signed out (sign-in page, installed-app manifest).
    for (const who of [f.owner, f.t]) {
      expect(await who.query(api.organizations.getPublicLoginImageUrl, {})).toBeTruthy();
      expect(await who.query(api.organizations.getPublicAppIconUrl, {})).toBeTruthy();
    }
  });

  it("the invoice logo is saved for every company of the shop", async () => {
    const f = await fixture();
    await f.owner.mutation(api.organizations.setInvoiceLogo, { storageId: f.image });
    expect(await f.owner.query(api.organizations.getInvoiceLogoUrl, {})).toBeTruthy();
    const orgs = await f.t.run(async (ctx) => Promise.all([ctx.db.get(f.daily), ctx.db.get(f.gst)]));
    expect(orgs.map((o) => o?.invoiceLogoStorageId)).toEqual([f.image, f.image]);
  });

  it("refuses a file that is not an image", async () => {
    const f = await fixture();
    await expect(f.owner.mutation(api.organizations.setInvoiceLogo, { storageId: f.text })).rejects.toThrow("image file");
    expect(await f.owner.query(api.organizations.getInvoiceLogoUrl, {})).toBeNull();
  });
});
