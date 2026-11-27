import { describe, expect, it } from "vitest";
import { buildXlsx, columnName, crc32, excelDate, xlsxParts } from "./xlsx-export";
import { saleLinesSheet, type SaleExportLine } from "./sales-export";

/** Reads a stored (uncompressed) zip back into path → text. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, string>();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const crc = view.getUint32(at + 14, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.slice(at + 30, at + 30 + nameLength));
    const data = bytes.slice(at + 30 + nameLength, at + 30 + nameLength + size);
    expect(crc32(data)).toBe(crc);
    files.set(name, new TextDecoder().decode(data));
    at += 30 + nameLength + size;
  }
  return files;
}

const line = (overrides: Partial<SaleExportLine>): SaleExportLine => ({
  invoiceNumber: "GST-0001", createdAt: new Date(2026, 10, 22, 15, 30).getTime(), status: "finalized", isGst: true,
  customerName: "Ravi & Sons <Hubli>", customerPhone: "9876543210", customerGstin: "29ABCDE1234F1Z5", stateOfSupply: "Karnataka", paymentModes: "cash",
  billDiscountPaise: 50000, oldItemDeductionPaise: 200000, oldItemDeductionNote: "old ring", oldGoldExchangePaise: 0,
  roundOffPaise: -40, billTotalPaise: 1_000_000, amountPaidPaise: 1_000_000,
  lineNumber: 1, itemName: "Ring", category: "Rings", description: "Ladies ring", hsnCode: "7113", purity: "22K",
  pieces: 1, grossWeightMg: 5_250, stoneWeightMg: 0, netWeightMg: 5_000, ratePerGramPaise: 650_000,
  makingChargePaise: 0, lineDiscountPaise: 10_000, taxablePaise: 3_240_000, gstRateBasisPoints: 300,
  cgstPaise: 48_600, sgstPaise: 48_600, igstPaise: 0, lineTotalPaise: 3_337_200,
  ...overrides,
});

describe("xlsx export", () => {
  it("names columns like Excel", () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });

  it("turns a timestamp into Excel's day number for that local day", () => {
    expect(excelDate(new Date(2026, 0, 1, 23, 59).getTime())).toBe(46023);
  });

  it("writes a valid zip with every workbook part", () => {
    const files = unzip(buildXlsx([{ name: "Sales", columns: [{ header: "A" }], rows: [["x"]] }]));
    expect([...files.keys()]).toEqual([
      "[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml",
    ]);
  });

  it("escapes text, writes numbers as numbers and skips empty cells", () => {
    const sheet = saleLinesSheet("Sales", [line({}), line({ lineNumber: 2, itemName: "Chain", lineDiscountPaise: 0 })]);
    const xml = new Map(xlsxParts([sheet])).get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain("Ravi &amp; Sons &lt;Hubli&gt;");
    expect(xml).not.toContain("<Hubli>");
    expect(xml).toContain('<c r="J2" s="4"><v>5.25</v></c>'); // gross weight in grams
    expect(xml).toContain('<c r="B2" s="6"><v>46348</v></c>'); // 22-11-2026
    expect(xml).toContain('<autoFilter ref="A1:AF3"/>');
    // Bill discount + line discount on the first line; the second line has none.
    expect(xml).toContain('<c r="N2" s="3"><v>600</v></c>');
    expect(xml).not.toContain('r="N3"');
    // Old deduction only once per bill.
    expect(xml).toContain('<c r="O2" s="3"><v>2000</v></c>');
    expect(xml).not.toContain('r="O3"');
  });

  it("leaves the GST columns empty on a non-GST bill", () => {
    const [row] = saleLinesSheet("Sales", [line({ isGst: false, cgstPaise: 0, sgstPaise: 0 })]).rows;
    expect(row.slice(16, 23)).toEqual(["Non-GST", "", null, null, null, null, null]);
  });

  it("makes sheet names Excel accepts and unique", () => {
    const workbook = new Map(xlsxParts([
      { name: "Sales: 2026/11", columns: [], rows: [] },
      { name: "Sales: 2026/11", columns: [], rows: [] },
    ])).get("xl/workbook.xml")!;
    expect(workbook).toContain('name="Sales  2026 11"');
    expect(workbook).toContain('name="Sales  2026 11 2"');
  });
});

describe("Vyapar sale report Excel", () => {
  it("puts 'Generated on' above the header and only the chosen columns", async () => {
    const { vyaparSaleSheets } = await import("./vyapar-sale-excel");
    const lines = [{ ...line({ paymentModes: "cash, upi", paymentAmounts: [{ mode: "cash", amountPaise: 600_000 }, { mode: "upi", amountPaise: 400_000 }] }), saleId: "s1" }];
    const sheets = vyaparSaleSheets(lines, new Set(["date", "invoiceNo", "partyName", "total", "paymentBreakup", "paymentStatus", "itemDetails"]), new Date(2026, 10, 25, 17, 55));
    expect(sheets.map((s) => s.name)).toEqual(["Sale Report", "Item Details"]);
    expect(sheets[0].preamble).toEqual(["Generated on Nov 25, 2026 at 5:55 pm"]);
    expect(sheets[0].columns.map((c) => c.header)).toEqual(["Date", "Invoice No", "Party Name", "Transaction Type", "Total Amount", "Cash", "UPI", "Payment Status"]);
    expect(sheets[0].rows[0].slice(1)).toEqual(["GST-0001", "Ravi & Sons <Hubli>", "Sale", 10_000, 6_000, 4_000, "Paid"]);

    const xml = new Map(xlsxParts(sheets)).get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain('<c r="A1" t="inlineStr"><is><t xml:space="preserve">Generated on Nov 25, 2026 at 5:55 pm</t>');
    expect(xml).toContain('<row r="3"><c r="A3" s="1"');
    expect(xml).toContain('<row r="4">');
    expect(xml).toContain('<pane ySplit="3" topLeftCell="A4"');
    expect(xml).toContain('<autoFilter ref="A3:H4"/>');
  });
});
