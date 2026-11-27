/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { COLUMNS, billPayments, importKey, oldGoldArgs, oldGoldValuePaise, parseBillRows, parseBillWorkbook, purchaseItemArgs, purchaseTotalPaise, saleItemArgs, saleTotalPaise, templateSheets } from "../src/lib/bill-import";
import { buildXlsx } from "../src/lib/xlsx-export";
import { readXlsxSheets } from "../src/lib/xlsx-import";
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** A company with gold boxes 1 and 2, silver box 5, purities 22K / 925 and a 3% GST rate. */
async function fixture(companyType: "daily_sales" | "gst" | "multipurpose") {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Owner" });
    const org = await ctx.db.insert("organizations", { name: "NRK", companyType, createdAt: 1 });
    await ctx.db.insert("branches", { organizationId: org, name: "Main", isDefault: true, createdAt: 1 });
    await ctx.db.insert("memberships", { userId, organizationId: org, role: "owner", status: "active", createdAt: 1 });
    const customer = await ctx.db.insert("customers", { organizationId: org, name: "Hulagappa", customerType: "cash", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const supplier = await ctx.db.insert("suppliers", { organizationId: org, name: "Wholesaler", openingBalancePaise: 0, isActive: true, createdAt: 1 });
    const gold22 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "gold", label: "22K", purityBasisPoints: 9166, isActive: true });
    const silver925 = await ctx.db.insert("metalPurities", { organizationId: org, metal: "silver", label: "925", purityBasisPoints: 9250, isActive: true });
    const gst3 = await ctx.db.insert("taxConfigurations", { organizationId: org, name: "GST 3%", cgstBasisPoints: 150, sgstBasisPoints: 150, igstBasisPoints: 300, isActive: true });
    return { userId, customer, supplier, gold22, silver925, gst3 };
  });
  const owner = t.withIdentity({ subject: `${data.userId}|s` });
  const boxes: Record<string, Id<"boxes">> = {
    "1": await owner.mutation(api.boxes.createNext, { boxNumber: 1, metal: "gold", openingWeightMg: 1_000_000 }),
    "2": await owner.mutation(api.boxes.createNext, { boxNumber: 2, metal: "gold", openingWeightMg: 1_000_000, openingPieces: 50 }),
    "5": await owner.mutation(api.boxes.createNext, { boxNumber: 5, metal: "silver", openingWeightMg: 5_000_000 }),
  };
  return { t, owner, boxes, ...data };
}

/** The template's sample rows as a client types them, with their own bill numbers (the untouched samples are never imported). */
const RENUMBER: Record<string, string> = { "1001": "3001", "1002": "3002", "1003": "3003", "S-55": "S-56" };
const sheet = (kind: "sale" | "purchase") => [COLUMNS[kind].map((c) => c.header), ...templateSheets(kind)[1].rows.map((r) => r.map((c, i) => (i === 0 ? RENUMBER[String(c)] ?? String(c) : String(c ?? ""))))];

describe("a client's filled template, uploaded, books every bill", () => {
  for (const companyType of ["daily_sales", "gst", "multipurpose"] as const) {
    it(`${companyType}: bills typed on the Example sheet are read from the file and saved; samples are not`, async () => {
      const f = await fixture(companyType);
      // GST company: every bill GST. Multipurpose: one GST bill and one Daily Sales bill.
      const gstCell = (gst: boolean) => (companyType === "multipurpose" ? (gst ? "Yes" : "No") : "");
      const sheets = templateSheets("sale");
      sheets[1].rows.push(
        ["501", "20-11-2026", "Ramesh", "9845012345", gstCell(true), "1", "Gold Ring", "Gold", "22K", "1", "4.250", "4.100", "12500", "Per gram", "450", "", "", "", "", "3", "UPI", ""],
        ["501", "", "", "", "", "2", "Gold Stud", "Gold", "22K", "2", "3.000", "", "12500", "Fixed", "600", "", "", "", "", "3", "", ""],
        ["502", "21-11-2026", "Hulagappa", "", gstCell(false), "5", "Silver Chain", "Silver", "925", "", "25.000", "", "95", "", "", "", "", "", "", "", "Cash", "1000"],
      );
      const parsed = parseBillWorkbook("sale", await readXlsxSheets(buildXlsx(sheets)));
      expect(parsed.error).toBeUndefined();
      expect(parsed.skippedExampleRows).toBe(4);
      expect(parsed.bills.map((b) => [b.billNo, b.lines.length, b.errors])).toEqual([["501", 2, []], ["502", 1, []]]);

      let firstArgs: Parameters<typeof f.owner.mutation<typeof api.sales.create>>[1] | undefined;
      for (const bill of parsed.bills) {
        const isGst = companyType === "gst" || (companyType === "multipurpose" && bill.gstBill === true);
        const items = bill.lines.map((line) =>
          saleItemArgs(line, { boxId: f.boxes[line.box], productId: undefined as Id<"products"> | undefined, metalPurityId: line.metal === "silver" ? f.silver925 : f.gold22, metal: line.metal, taxConfigurationId: isGst ? f.gst3 : undefined }),
        );
        const totalPaise = saleTotalPaise(bill.lines, () => (isGst ? 300 : 0));
        const { payments } = billPayments(bill, totalPaise);
        const args = { invoiceNumber: bill.billNo, customerId: f.customer, isGst, items, discountMode: "none" as const, discountValue: 0, payments, billDate: bill.billDate, idempotencyKey: importKey("sale", bill) };
        firstArgs ??= args;
        const { saleId } = await f.owner.mutation(api.sales.create, args);
        const { sale } = await f.owner.query(api.sales.getInvoiceData, { saleId });
        expect(sale.totalPaise).toBe(totalPaise);
        expect(sale.amountPaidPaise).toBe(bill.amountPaidPaise ?? totalPaise);
        expect(sale.invoiceNumber).toBe(companyType === "multipurpose" && isGst ? `GST-0${bill.billNo}` : bill.billNo);
      }

      // A bill number already in the app is refused with a clear message (the dialog then suggests unticking "Use the Bill No").
      // (Same bill, a changed sheet: new import key, same Bill No.)
      await expect(f.owner.mutation(api.sales.create, { ...firstArgs!, idempotencyKey: "changed-sheet" })).rejects.toThrow(/already exists/);
    });
  }
});

describe("Excel bill import books bills like the bill screens", () => {
  for (const companyType of ["daily_sales", "gst"] as const) {
    it(`${companyType}: the example sales bills save, paid in full, with the sheet's bill numbers`, async () => {
      const f = await fixture(companyType);
      const isGst = companyType === "gst";
      const { bills } = parseBillRows("sale", sheet("sale"));
      for (const bill of bills) {
        const gstBp = () => (isGst ? 300 : 0);
        const items = bill.lines.map((line) => {
          const purity = line.metal === "silver" ? f.silver925 : f.gold22;
          return saleItemArgs(line, { boxId: f.boxes[line.box], productId: undefined as Id<"products"> | undefined, metalPurityId: purity, metal: line.metal, taxConfigurationId: isGst ? f.gst3 : undefined });
        });
        const totalPaise = saleTotalPaise(bill.lines, gstBp);
        const { payments } = billPayments(bill, totalPaise);
        const oldGoldExchange = oldGoldArgs(bill, f.gold22);
        const { saleId } = await f.owner.mutation(api.sales.create, {
          invoiceNumber: bill.billNo, customerId: f.customer, isGst, items, discountMode: "none", discountValue: 0, payments, oldGoldExchange, billDate: bill.billDate, idempotencyKey: importKey("sale", bill),
        });
        const invoice = await f.owner.query(api.sales.getInvoiceData, { saleId });
        // The total worked out from the sheet is the server's total, so "paid in full" is exactly right.
        expect(invoice.sale.totalPaise).toBe(totalPaise);
        expect(invoice.sale.invoiceNumber).toBe(bill.billNo);
        expect(invoice.items.map((i) => i.pieces)).toEqual(bill.lines.map((l) => l.pieces));
        // Old gold counts as paid: blank Amount Paid = cash for the rest, so the bill is fully paid.
        expect(invoice.sale.amountPaidPaise).toBe(bill.amountPaidPaise === undefined ? totalPaise : bill.amountPaidPaise + oldGoldValuePaise(bill));
        if (bill.oldGold) {
          // 3003: 10 g old 22K less 5% melting = 9.5 g × ₹11,500 = ₹1,09,250; wastage 2% and stone ₹500 are on the line.
          expect(oldGoldValuePaise(bill)).toBe(10_925_000);
          expect(invoice.oldGoldExchange).toMatchObject({ grossWeightMg: 10_000, meltingDeductionBasisPoints: 500, exchangeValuePaise: 10_925_000 });
          expect(invoice.items[0]).toMatchObject({ wastageBasisPoints: 200, stoneChargePaise: 50_000 });
        }
        // Same file uploaded again: not booked twice.
        const again = await f.owner.mutation(api.sales.create, {
          invoiceNumber: bill.billNo, customerId: f.customer, isGst, items, discountMode: "none", discountValue: 0, payments, oldGoldExchange, billDate: bill.billDate, idempotencyKey: importKey("sale", bill),
        });
        expect(again.duplicate).toBe(true);
      }
      // Bill 3001 took 5 g from box 1 and 10 g (2 pcs) from box 2, bill 3003 a 20 g bangle from box 1; box 1 keeps weight only.
      const list = await f.owner.query(api.boxes.list, {});
      const box = (n: number) => list.find((b) => b.boxNumber === n)!;
      expect([box(1).weightMg, box(1).pieces]).toEqual([975_000, 0]);
      expect([box(2).weightMg, box(2).pieces]).toEqual([990_000, 48]);
    });

    it(`${companyType}: the example purchase bill saves with the sheet's total`, async () => {
      const f = await fixture(companyType);
      const isGst = companyType === "gst";
      const { bills } = parseBillRows("purchase", sheet("purchase"));
      const [bill] = bills;
      const items = [];
      for (const line of bill.lines) {
        const productId = await f.owner.mutation(api.products.create, { name: line.item, unit: "piece", itemType: "product" });
        items.push(purchaseItemArgs(line, { productId, boxId: f.boxes[line.box], metalPurityId: f.gold22, metal: line.metal }));
      }
      const gstBasisPoints = isGst ? bill.gstBasisPoints ?? 0 : 0;
      const totalPaise = purchaseTotalPaise(bill.lines, gstBasisPoints);
      const { paid, payments } = billPayments(bill, totalPaise);
      const { purchaseId } = await f.owner.mutation(api.purchases.create, {
        supplierId: f.supplier, items, gstBasisPoints, amountPaidPaise: paid, payments, roundOff: true, supplierBillNumber: bill.billNo, billDate: bill.billDate, idempotencyKey: importKey("purchase", bill),
      });
      const purchase = await f.t.run((ctx) => ctx.db.get(purchaseId));
      expect(purchase).toMatchObject({ totalPaise, amountPaidPaise: 0, supplierBillNumber: "S-56" });
    });
  }
});
