# KLB JewelPro
> **Premium Jewellery Management SaaS Platform**  
> Developed by **KalaburagiTech**

---

## 💎 Overview

**KLB JewelPro** is a modern, high-performance Jewellery Enterprise Resource Planning (ERP) and billing SaaS platform designed specifically for jewellery shop owners, counter billing operators, and bullion traders across India.

Engineered with a luxury brand aesthetic, KLB JewelPro combines deep charcoal black surfaces, warm metallic gold accents (`#D4AF37`), and clean typography to deliver an executive-grade experience across desktop, tablet, and mobile devices.

---

## 🚀 Key Modules & Capabilities

### 1. Executive Dashboard
- **Daily Counter Overview**: Real-time sales, purchases, cash receipts, and UPI collections.
- **Weight-Based Inventory Pool**: Instant visibility into total gold and silver stock in grams down to milligrams (mg).
- **Purity Breakdown**: Live stock grouped by karat and purity (24K, 22K, 18K, 14K, Silver 999, Silver 925).
- **Financial Balances**: Total receivables due from customers and payables due to suppliers.
- **Sales Trend Analytics**: Interactive Recharts visual performance chart with timeframe toggles (Week, Month, Quarter, Half-Year, Year).
- **Recent Invoices**: Instant table of today's sales invoices with one-click print and WhatsApp sharing.
- **Live Metal Rates**: Real-time ticker for Gold (24K/22K/18K) and Silver bullion rates.

### 2. Fast Jewellery Billing & POS
- **Dual Flow**: Rapid serialized box billing or custom ornament entry.
- **Precise Financial Math**: Integer paise and milligram calculations without floating point rounding errors.
- **Jewellery Specifics**: Gross weight, stone weight deductions, net weight, wastage basis points, and making charges (per gram or per piece).
- **Old Metal Trade-In**: Seamless calculation of old gold / silver exchange against current bill.
- **GST & Tax Compliance**: Automatic CGST, SGST, and IGST computation based on place of supply.
- **Multi-Split Payments**: Combined settlement via Cash, UPI/QR, Card, and Bank Transfer.
- **Held Bills**: Park incomplete bills on counter rush hours and resume anytime.

### 3. Box Management & Physical Inventory
- **Serialized Box Tracking**: Dedicated physical boxes with distinct numbers, locations, and metal types.
- **Multi-Item Boxes**: Store multiple ornament items inside trays or boxes with per-item piece and weight counters.
- **Stock Movements & Journal**: Full audit trail of box openings, purchases, sales, transfers, and adjustments.
- **Barcode & Label Printing**: Standardized barcode printing for item trays.

### 4. Sales & Purchase Management
- **Invoices Register**: Filter by date range, financial year, firm, operator, or payment status.
- **Document Management**: Quotations, Proforma Invoices, Delivery Challans, Orders, Credit Notes, and Returns.
- **Supplier Ledger**: Track bullion purchases, old metal credits, and karigar job-work accounts.

### 5. GST Filing & Business Reports
- **Statutory Returns**: GSTR-1, GSTR-2, GSTR-3B, GSTR-9, and HSN-wise sales summaries.
- **MIS & Financial Statements**: Day Book, Profit & Loss, Balance Sheet, Cash Flow, and Party Ledgers.
- **Export Capabilities**: Multi-format export to Excel (`.xlsx`) and PDF.

### 6. Multi-Firm & Role Security
- **Multi-Company Architecture**: Run Retail Billing and GST Wholesale firms within the same account.
- **Role-Based Access Control (RBAC)**: Owner, Admin, Cashier, and View-Only Staff permissions.
- **Terminal App Lock**: Fast PIN-based workstation lockout with brute-force protection.

---

## 🛠 Tech Stack

- **Frontend**: Next.js 16 (App Router), React 19, TypeScript
- **Styling**: Tailwind CSS, Lucide Icons, Radix UI Primitives, Recharts
- **Backend & Database**: Convex Reactive Cloud Backend
- **Testing**: Vitest (`convex-test`)
- **PDF & Barcode Generation**: `jspdf`, `html2canvas-pro`, `qrcode`

---

## ⚙️ Environment Configuration

Ensure your `.env.local` contains the Convex development deployment settings:

```env
CONVEX_DEPLOYMENT=dev:unique-guineapig-840
CONVEX_URL=https://unique-guineapig-840.convex.cloud
NEXT_PUBLIC_CONVEX_URL=https://unique-guineapig-840.convex.cloud
NEXT_PUBLIC_CONVEX_SITE_URL=https://unique-guineapig-840.convex.site
```

---

## 💻 Development & Build

### Install Dependencies
```bash
npm install
```

### Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### Run Test Suite
```bash
npm test
```

### Build for Production
```bash
npm run build
```

---

## 📱 Responsive Multi-Breakpoint Support

KLB JewelPro is designed from the ground up for high productivity across all devices:
- **Desktop (1024px – 1440px+)**: High-density work views, collapsible navigation sidebar with tooltips, spreadsheet-style fast data entry.
- **Tablet (768px – 1024px)**: Touch-optimized controls, adaptive side navigation, responsive financial tables.
- **Mobile (360px – 430px)**: Bottom-sheet drawers, card-based responsive tables, touch-friendly oversized action targets, and mobile-friendly POS.

---

## 🔒 License & Copyright

Copyright © 2026 **KalaburagiTech**. All rights reserved.  
Product Name: **KLB JewelPro**
