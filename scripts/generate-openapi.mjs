#!/usr/bin/env node
// Builds docs/api/openapi.json (Swagger / OpenAPI 3.0) from the Convex backend.
//
//   npx convex function-spec > function-spec.json
//   node scripts/generate-openapi.mjs function-spec.json
//
// Every public query, mutation and action becomes POST /api/run/{module}/{name}
// (Convex's HTTP API). Argument schemas come from the functions' validators;
// descriptions come from the /** … */ comment above each `export const`.
import fs from "node:fs";
import path from "node:path";

const specFile = process.argv[2];
if (!specFile) {
  console.error("usage: node scripts/generate-openapi.mjs <function-spec.json>");
  process.exit(1);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const spec = JSON.parse(fs.readFileSync(specFile, "utf8").replace(/^﻿/, ""));

const MODULES = {
  accountEntries: ["Accounts", "Capital, loans, assets and other income entries"],
  accountingYears: ["Accounting years", "Financial years and year closing"],
  appPreferences: ["Settings", "Company-wide preferences (General / Item / Transaction settings)"],
  appSecurity: ["Security", "App passcode and lock"],
  auditTrail: ["Audit trail", "Who changed what, and when"],
  auth: ["Authentication", "Sign-in helpers (Convex Auth)"],
  autoBackup: ["Backup", "Scheduled automatic backups"],
  balanceSheet: ["Reports - accounts", "Balance sheet and trial balance"],
  boxEntries: ["Boxes", "Items inside a box, each with its own details and stock"],
  boxes: ["Boxes", "Boxes: create, edit, delete, transfer, scan lookup"],
  cashBank: ["Cash & bank", "Cash-in-hand and bank accounts, transfers"],
  cashReports: ["Reports - cash", "Day book, cash flow and bank statement"],
  customFields: ["Settings", "Typed custom fields on parties, items and bills"],
  customers: ["Parties", "Customers (sales parties) and their ledgers"],
  dashboard: ["Dashboard", "Home screen tiles and charts"],
  dataManagement: ["Data management", "Backup, restore, recycle bin, company reset"],
  ewayBills: ["GST", "E-way bills"],
  expenses: ["Expenses", "Shop expenses"],
  girvi: ["Girvi", "Girvi (pledge) loans and receipts"],
  gstReports: ["GST", "GSTR-1, GSTR-2, GSTR-3B, GSTR-9 and HSN summary"],
  heldBills: ["Sales", "Bills put on hold to serve another customer"],
  itemStock: ["Stock", "Loose item stock (GST company items without a box)"],
  memberships: ["Users & roles", "Staff logins, roles and per-menu access"],
  metalPurities: ["Masters", "Metal purities (22K, 916, 925 ...)"],
  metalRates: ["Masters", "Daily gold and silver rates"],
  notes: ["Notes", "Business notes and employee salary records"],
  organizations: ["Companies", "Companies, business profile, first-run setup"],
  partyReports: ["Reports - parties", "Party statement and party-wise reports"],
  products: ["Masters", "Item list"],
  purchases: ["Purchases", "Purchase bills, orders and returns"],
  reports: ["Reports - sales & stock", "Sales, purchase, profit and stock reports"],
  sales: ["Sales", "Sale bills, quotations, orders, challans, returns, credit notes"],
  search: ["Search", "Global transaction search"],
  stockAdjustments: ["Stock", "Stock adjustments with a reason"],
  stockCategories: ["Masters", "Item categories"],
  stockGroups: ["Masters", "Stock groups"],
  stockReports: ["Reports - sales & stock", "Item-wise and category-wise stock"],
  suppliers: ["Parties", "Suppliers (purchase parties) and their ledgers"],
  taxConfigurations: ["Masters", "GST rates"],
};

/** The /** … *\/ comment right above `export const name` in convex/<module>.ts. */
function docComment(moduleName, fnName) {
  const file = path.join(root, "convex", `${moduleName}.ts`);
  if (!fs.existsSync(file)) return "";
  const src = fs.readFileSync(file, "utf8");
  const at = src.search(new RegExp(`export const ${fnName}\\b`));
  if (at < 0) return "";
  const before = src.slice(0, at).trimEnd();
  if (before.endsWith("*/")) {
    const start = before.lastIndexOf("/**");
    if (start >= 0) return before.slice(start + 3, -2).split("\n").map((l) => l.replace(/^\s*\* ?/, "")).join(" ").replace(/\s+/g, " ").trim();
  }
  const lines = before.split("\n");
  const comments = [];
  for (let i = lines.length - 1; i >= 0 && /^\s*\/\//.test(lines[i]); i--) comments.unshift(lines[i].replace(/^\s*\/\/ ?/, ""));
  return comments.join(" ").trim();
}

const UNITS = [
  [/Paise$/, "Money in paise (integer). ₹1,234.56 = 123456."],
  [/Mg$/, "Weight in milligrams (integer). 12.345 g = 12345."],
  [/BasisPoints$|Bp$/, "Percentage in basis points (integer). 3% = 300."],
  [/At$|Date$/, "Time in milliseconds since 1970-01-01 (Unix epoch)."],
];

function schema(v, fieldName) {
  let out;
  switch (v.type) {
    case "any": out = {}; break;
    case "null": out = { nullable: true, enum: [null] }; break;
    case "number": out = { type: "number" }; break;
    case "bigint": out = { type: "integer", format: "int64" }; break;
    case "boolean": out = { type: "boolean" }; break;
    case "string": out = { type: "string" }; break;
    case "bytes": out = { type: "string", format: "byte" }; break;
    case "literal": out = { enum: [v.value], type: typeof v.value === "number" ? "number" : typeof v.value === "boolean" ? "boolean" : "string" }; break;
    case "id": out = { type: "string", description: `ID of a \`${v.tableName}\` record.` }; break;
    case "array": out = { type: "array", items: schema(v.value) }; break;
    case "record": out = { type: "object", additionalProperties: schema(v.values.fieldType ?? v.values) }; break;
    case "object": {
      const properties = {};
      const required = [];
      for (const [k, f] of Object.entries(v.value)) {
        properties[k] = schema(f.fieldType, k);
        if (!f.optional) required.push(k);
      }
      out = { type: "object", properties, additionalProperties: false };
      if (required.length) out.required = required;
      break;
    }
    case "union": {
      const parts = v.value;
      if (parts.every((p) => p.type === "literal")) out = { type: typeof parts[0].value === "number" ? "number" : "string", enum: parts.map((p) => p.value) };
      else out = { oneOf: parts.map((p) => schema(p)) };
      break;
    }
    default: out = {};
  }
  if (fieldName && !out.description) {
    const unit = UNITS.find(([re]) => re.test(fieldName));
    if (unit && (out.type === "number" || out.type === "integer")) out.description = unit[1];
  }
  return out;
}

/** Descriptions for functions that have no doc comment in the code. */
const OVERRIDES = {
  "sales.create": "Save a new bill (sale invoice, quotation, order, challan, proforma): checks every line, takes stock out of the boxes, posts payments and the customer's ledger in one transaction. Retrying with the same idempotencyKey never makes a second bill.",
  "sales.cancel": "Cancel (delete) a bill: stock goes back into its boxes and the customer's ledger is reversed. The bill stays visible under Deleted and can be restored.",
  "sales.getInvoiceData": "Everything needed to show or print one bill: header, party, lines, taxes, payments, old-gold exchange.",
  "sales.getItems": "The item lines of one bill.",
  "sales.getOldGoldExchange": "The old-gold exchange recorded on a bill, if any.",
  "sales.listByCustomer": "A customer's bills, newest first.",
  "sales.listByDocumentType": "Bills of one type (quotation, sale order, delivery challan, sales return, credit note ...), newest first.",
  "purchases.create": "Save a purchase bill: stock goes into the chosen boxes, the supplier's ledger and payments are posted in one transaction.",
  "purchases.getItems": "The item lines of one purchase bill.",
  "purchases.listByDocumentType": "Purchase documents of one type (purchase order, purchase return), newest first.",
  "purchases.listBySupplier": "A supplier's purchase bills, newest first.",
  "dataManagement.remove": "Move a master record (party, item, box, purity, tax rate, bank account) to the recycle bin. Records in use are protected; a box made by mistake is deleted with its stock written off.",
  "dataManagement.restoreRecord": "Bring a record back from the recycle bin.",
  "dataManagement.deletedRecords": "Records of one master table that are in the recycle bin.",
  "dataManagement.listRecords": "Live records of one master table (id and name).",
  "dataManagement.exportBackup": "Download a full JSON backup of the current company.",
  "dataManagement.restore": "Restore the company from a JSON backup (Owner/Admin).",
  "dataManagement.clearCompanyData": "Wipe all of the company's data. Owner only; needs the typed confirmation and the app passcode.",
  "dataManagement.archivedTransactions": "Cancelled / deleted transactions, for the Manage Data screen.",
  "girvi.getPrintData": "Everything needed to print a girvi ticket.",
  "girvi.receive": "Record a girvi repayment (principal and interest).",
  "girvi.receipts": "Repayments recorded against a girvi loan.",
  "gstReports.gstr1": "GSTR-1 data (B2B, B2C, HSN) for a period.",
  "gstReports.hsnSummary": "HSN-wise summary of sales for a period.",
  "metalRates.setRate": "Save today's rate for a metal purity (rates are kept as history; old bills keep their own rate).",
  "metalRates.getHistory": "Rate history for a metal purity.",
  "organizations.selectCompany": "Switch the signed-in user to another company they belong to.",
  "organizations.createCompany": "Create a new company (GST Billing or Retail Billing).",
  "organizations.getProfile": "The current company's business profile.",
  "organizations.updateProfile": "Update the business profile (name, address, GSTIN, phone, invoice details).",
  "accountingYears.setClosed": "Close or reopen an accounting year.",
  "appSecurity.setMyAppPin": "Set the signed-in user's app passcode (stored hashed).",
  "appSecurity.verifyMyAppPin": "Check the app passcode to unlock the app.",
  "appSecurity.resetMyAppPinWithPassword": "Reset a forgotten passcode using the account password.",
  "appSecurity.getMyAppPinStatus": "Whether the user has a passcode and whether the lock is on.",
  "auth.signIn": "Sign in (email and password) and receive a session token.",
  "auth.signOut": "End the current session.",
  "auth.isAuthenticated": "Whether the caller is signed in.",
  "customers.getLedger": "A customer's ledger: every bill, payment and balance.",
  "suppliers.getLedger": "A supplier's ledger: every bill, payment and balance.",
  "customers.setDueDate": "Set the payment due date used for due reminders.",
  "cashBank.getLedger": "Every entry of a cash or bank account with its running balance.",
  "ewayBills.upsert": "Save the e-way bill details for a sale.",
  "ewayBills.getForSale": "The e-way bill details saved for a sale.",
  "memberships.updateMemberRole": "Change a staff member's role and menu access.",
  "memberships.setMemberStatus": "Activate or suspend a staff login.",
  "memberships.removeMember": "Remove a staff login from the company.",
  "memberships.listMembers": "Staff logins of the company with their roles.",
};
const NOUN = {
  accountEntries: "account entry", accountingYears: "accounting year", cashBank: "cash / bank account", customers: "customer", customFields: "custom field",
  expenses: "expense", girvi: "girvi loan", metalPurities: "metal purity", notes: "note", products: "item", stockCategories: "item category",
  stockGroups: "stock group", suppliers: "supplier", taxConfigurations: "GST rate", stockAdjustments: "stock adjustment", appPreferences: "settings",
  organizations: "company", purchases: "purchase", sales: "sale",
};
function fallbackSummary(moduleName, name) {
  const noun = NOUN[moduleName] ?? moduleName;
  if (name === "create" || name === "createAccount") return `Create a ${noun}.`;
  if (name === "update") return `Update a ${noun}.`;
  if (name === "list") return `List the company's ${noun} records.`;
  if (name === "listRecent") return `Most recent ${noun} records.`;
  if (name === "cancel") return `Cancel a ${noun}.`;
  if (name === "setActive") return `Mark a ${noun} active or inactive.`;
  if (name === "setPinned") return `Pin or unpin a ${noun}.`;
  if (name === "get") return `Read the company's ${noun}.`;
  if (name === "save") return `Save the company's ${noun}.`;
  if (/^generate.*UploadUrl$/.test(name)) return "Get a one-time URL to upload an image file.";
  if (/^set[A-Z]/.test(name)) return `Set the ${name.slice(3).replace(/([A-Z])/g, " $1").trim().toLowerCase()}.`;
  if (/^get[A-Z]/.test(name)) return `Read the ${name.slice(3).replace(/([A-Z])/g, " $1").trim().toLowerCase()}.`;
  return `${moduleName}.${name}`;
}

const KIND = { Query: "Query (read-only, cached, real-time over WebSocket)", Mutation: "Mutation (one database transaction: all or nothing)", Action: "Action (may call outside services)" };
const paths = {};
const tagNames = new Map();
// The owner's private company switch stays out of documents that may be passed on.
const fns = spec.functions.filter((f) => f.identifier && f.visibility?.kind === "public" && !f.identifier.startsWith("hiddenMode."));
fns.sort((a, b) => a.identifier.localeCompare(b.identifier));
for (const f of fns) {
  const [file, name] = f.identifier.split(":");
  const moduleName = file.replace(/\.js$/, "");
  const [tag, tagDescription] = MODULES[moduleName] ?? [moduleName, ""];
  tagNames.set(tag, tagNames.get(tag) ?? tagDescription);
  const comment = docComment(moduleName, name) || OVERRIDES[`${moduleName}.${name}`] || fallbackSummary(moduleName, name);
  const argsSchema = schema(f.args);
  const route = `/api/run/${moduleName}/${name}`;
  paths[route] = {
    post: {
      tags: [tag],
      operationId: `${moduleName}.${name}`,
      summary: comment ? comment.split(/(?<=[.:])\s/)[0].slice(0, 120) : `${moduleName}.${name}`,
      description: [
        comment,
        `**Type:** ${KIND[f.functionType] ?? f.functionType}.`,
        `**In the app:** \`useQuery\`/\`useMutation\`/\`useAction\`(\`api.${moduleName}.${name}\`).`,
      ].filter(Boolean).join("\n\n"),
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["args"],
              properties: { args: argsSchema, format: { type: "string", enum: ["json"], default: "json" } },
            },
          },
        },
      },
      responses: {
        200: { description: "Call finished. `status` says whether it succeeded.", content: { "application/json": { schema: { $ref: "#/components/schemas/ConvexResult" } } } },
        401: { description: "Not signed in, or the token has expired." },
      },
    },
  };
}

for (const f of spec.functions.filter((f) => f.functionType === "HttpAction")) {
  paths[f.path] ??= {};
  paths[f.path][f.method.toLowerCase()] = {
    tags: ["Authentication"],
    summary: f.path.includes("jwks") ? "Public keys that verify sign-in tokens (JWKS)" : "OpenID Connect discovery document",
    description: "Served from the `.convex.site` HTTP actions URL, not the `.convex.cloud` API URL.",
    security: [],
    responses: { 200: { description: "JSON document" } },
  };
}

const doc = {
  openapi: "3.0.3",
  info: {
    title: "NR Karakalli Jewellers ERP — Backend API",
    version: new Date().toISOString().slice(0, 10),
    description: [
      "The backend is a set of Convex functions. The web app calls them over a WebSocket (real-time); the same functions can be called over HTTPS as documented here.",
      "",
      "**Calling a function:** `POST /api/run/{module}/{function}` with body `{\"args\": {...}, \"format\": \"json\"}` and header `Authorization: Bearer <token>` (the token the web app holds after sign-in).",
      "",
      "**Result:** `{\"status\":\"success\",\"value\":...}` or `{\"status\":\"error\",\"errorMessage\":\"...\"}` — the error message is the same plain-English message the app shows.",
      "",
      "**Units:** money in integer paise, weight in integer milligrams, percentages in basis points (1 bp = 0.01%), times in epoch milliseconds.",
      "",
      "**Access:** every function checks the caller's company membership and role on the server. Staff only reach the menus and actions (View / Add / Edit / Delete) the Owner ticked for them.",
      "",
      `**Functions documented:** ${fns.length} public (internal and scheduled functions are not callable from outside and are not listed).`,
    ].join("\n"),
  },
  servers: [{ url: spec.url ?? "https://<deployment>.convex.cloud", description: "Convex deployment (production)" }],
  security: [{ bearerAuth: [] }],
  tags: [...tagNames].sort(([a], [b]) => a.localeCompare(b)).map(([name, description]) => ({ name, description })),
  paths,
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Convex Auth token issued at sign-in." } },
    schemas: {
      ConvexResult: {
        oneOf: [
          { type: "object", required: ["status", "value"], properties: { status: { type: "string", enum: ["success"] }, value: { description: "The function's return value." }, logLines: { type: "array", items: { type: "string" } } } },
          { type: "object", required: ["status", "errorMessage"], properties: { status: { type: "string", enum: ["error"] }, errorMessage: { type: "string", example: "Box 102 is used on sale bill 0045. Cancel or delete that bill first, or mark the box inactive instead." }, errorData: {} } },
        ],
      },
    },
  },
};

const outDir = path.join(root, "docs", "api");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "openapi.json"), JSON.stringify(doc, null, 2) + "\n");
console.log(`Wrote docs/api/openapi.json: ${fns.length} functions, ${Object.keys(paths).length} paths, ${tagNames.size} tags.`);
