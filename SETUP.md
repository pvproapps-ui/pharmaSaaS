# PharmaSmart - Setup Guide

## Prerequisites
- Node.js 18+
- PostgreSQL 14+
- npm or pnpm

## 1. Database Setup

Create a PostgreSQL database:
```sql
CREATE DATABASE pharmacy_saas;
```

## 2. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Copy env file
cp .env.example .env
# Edit .env with your PostgreSQL credentials

# Generate Prisma client
npm run db:generate

# Run migrations (creates all tables)
npm run db:migrate:deploy

# Start dev server
npm run dev
```

Backend runs on: http://localhost:5000

**Master Admin credentials (from .env):**
- Email: value of MASTER_ADMIN_EMAIL (only used to create the first master admin)
- Password: value of MASTER_ADMIN_PASSWORD — change it after first login

## 3. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start dev server
npm run dev
```

Frontend runs on: http://localhost:5173

## 4. Project Structure

```
pharmacy-saas/
├── backend/
│   ├── src/
│   │   ├── config/         # Environment config
│   │   ├── controllers/    # Business logic
│   │   ├── middleware/     # Auth, error handling
│   │   ├── routes/         # API routes
│   │   ├── utils/          # JWT, barcode utils
│   │   ├── app.ts          # Express app entry
│   │   └── seed.ts         # Master admin seeder
│   └── prisma/
│       └── schema.prisma   # PostgreSQL schema
│
└── frontend/
    └── src/
        ├── api/            # Axios API clients
        ├── components/     # UI components
        │   ├── layout/     # AppLayout, Sidebar, Header
        │   ├── ui/         # Button, Input, Card, Badge
        │   └── shared/     # StatsCard, etc.
        ├── hooks/          # use-toast
        ├── pages/          # All pages
        │   ├── auth/       # LoginPage
        │   ├── branches/   # BranchesPage (Master Admin)
        │   ├── dashboard/  # Dashboard, MasterDashboard
        │   ├── inventory/  # MedicinesPage
        │   ├── sales/      # SalesPage, NewSalePage (POS)
        │   ├── purchases/  # PurchasesPage, NewPurchasePage
        │   ├── customers/  # CustomersPage
        │   ├── suppliers/  # SuppliersPage
        │   ├── employees/  # EmployeesPage
        │   ├── reports/    # ReportsPage
        │   └── settings/   # SettingsPage
        ├── store/          # Zustand auth store
        └── types/          # TypeScript types
```

## 5. Multi-Branch Architecture

- **Master Admin** (no branch) — creates/manages all branches
- **Branch Admin** — manages single branch: users, inventory, POS, settings
- **Manager** — can manage employees, inventory, sales, purchases
- **Salesman** — can create sales, view inventory

All data is strictly isolated by `branchId`. No data leaks between branches.

## 6. API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | /api/auth/login | Login |
| GET | /api/auth/me | Get current user |
| GET | /api/branches | List all branches (Master Admin) |
| POST | /api/branches | Create branch (Master Admin) |
| GET | /api/dashboard | Branch dashboard |
| GET | /api/dashboard/master | Platform dashboard |
| GET | /api/medicines | List medicines |
| POST | /api/medicines | Add medicine |
| GET | /api/sales | List sales |
| POST | /api/sales | Create sale |
| POST | /api/sales/return | Process return |
| GET | /api/purchases | List purchases |
| POST | /api/purchases | Create purchase |
| GET | /api/customers | List customers |
| GET | /api/suppliers | List suppliers |
| GET | /api/employees | List employees |
| GET | /api/reports/sales | Sales report |
| GET | /api/reports/stock | Stock report |
| GET | /api/settings | Branch settings |

## 7. Uploads

File uploads are stored in `backend/uploads/`. Make sure the directory exists:
```bash
mkdir backend/uploads
```

## 8. Operations (production)

### Deploying
```bash
# Backend — compiled to backend/dist and run by pm2 as "pharma-backend"
cd backend && npm run build && npx prisma migrate deploy && pm2 restart pharma-backend
# Frontend — nginx serves frontend/dist directly
cd frontend && npm run build
```

### Database migrations
Schema changes go through Prisma migrations in `backend/prisma/migrations`
(`0_init` is the baseline of the original schema). Create one with
`npx prisma migrate dev --name <change>` against a development database,
review the SQL, then apply in production with `npm run db:migrate:deploy`.
Do not use `prisma db push` against production.

### Tests
`cd backend && npm run test:e2e` starts a throwaway PostgreSQL cluster and the
API from source, runs every suite in `tests/e2e/` (security, stock and ledger
integrity, GST, prescriptions, purchase orders, returns, role permissions) and
cleans up. It never touches the real database. Requires the PostgreSQL server
binaries (`/usr/lib/postgresql/<version>/bin`).

### Backups
`ops/backup-db.sh` writes a compressed `pg_dump` to
`/home/sysadmin/pharmaSaaS-backups/db` and keeps 14 days. It runs nightly at
02:30 IST from the `sysadmin` crontab; output goes to
`/home/sysadmin/pharmaSaaS-backups/backup.log`. Restore with
`pg_restore --clean --no-owner -d pharmacy_saas <file.dump>`.

### Optional environment settings (backend/.env)
| Variable | Purpose |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Enables password-reset emails and the daily low-stock / expiry email to each branch's notification address. Without `SMTP_HOST` these stay off. |
| `APP_URL` | Base URL used in emailed links (defaults to `CORS_ORIGIN`). |
| `APP_TZ` | Business timezone for "today", closings and charts (default `Asia/Kolkata`). |
| `ANTHROPIC_API_KEY` | Enables **Scan distributor bill** on New Purchase (Claude reads the invoice photo/PDF). Roughly ₹3–4 per bill. Without it the button stays hidden. |
| `BILL_READER_MODEL` | Optional model override for bill reading (default `claude-opus-5-5`). |
| `ANTHROPIC_API_KEY` (same key) | Also enables **Ask PharmaSmart** (business questions answered from your own reports). Each question is one paid API call; limited to 40 per user per hour. |
| `ASSISTANT_MODEL` | Optional model override for Ask PharmaSmart (default `claude-opus-5-5`). |
| `BILL_READER_PROVIDER` | `auto` (default): supplier invoices are read free on the server — PDF text layer (exact), Excel/CSV, Tesseract OCR for photos/scans — and photos use Claude only if `ANTHROPIC_API_KEY` is set and the plan includes AI bill reading. `local` = never use Claude. Reading runs in a separate child process so a bad file can't affect the API. |
| `BILL_STORAGE_DIR` | Where scanned supplier bills are kept (default `backend/storage/bills`, outside the public uploads folder; back it up with the database). |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Enables online subscription payment on the Subscription page. Without them the page says "contact PharmaSmart to renew". |
| `RAZORPAY_WEBHOOK_SECRET` | Secret of the Razorpay webhook pointing at `https://pharmasmart.online/api/public/razorpay/webhook` (events: payment.captured, order.paid, payment.failed). |
| `DRUG_DB_BASE` | NRCeS Drug Information Service Bundle (DISB) used for medicine/generic lookups by code. Production: `http://127.0.0.1:9090` (DISB run locally under pm2 as `disb`). The old public mirror drugdb.in stopped serving it in Nov 2026. CC BY 4.0 — keep the on-screen credit. |
| `NATIONAL_INDEX_FILE` | TSV of all DISB medicines that the backend searches in memory (DISB itself has no name search). Build it with `ops/disb/export.sh <DISB folder>`; unset → falls back to `DRUG_DB_BASE/search`. |
| `SUBSCRIPTION_GST_PERCENT` | GST on subscriptions (default 18). |
| `PLATFORM_LEGAL_NAME`, `PLATFORM_GSTIN`, `PLATFORM_STATE_CODE` | Seller details printed on subscription tax invoices (state code decides CGST+SGST vs IGST; default 37 = Andhra Pradesh). |

### Pricing and tax rules
- MRP is tax-inclusive. The server prices every sale from MRP (batch MRP when
  stock is batched), applies line and bill discounts, and extracts GST from the
  price. The POS shows the server's quote (`POST /api/sales/quote`).
- Purchase prices are tax-exclusive; GST is added on top as input tax.
- Customers in another state (by state code / GSTIN) are billed IGST.
- Stock is sold earliest-expiry-first across batches; every unit received,
  opened or adjusted lives in a batch.

## 9. Android app (`mobile/`)

Expo SDK 57 counter app for pharmacy staff (master admins use the website).
Package `com.pvproapps.pharmasmart`, EAS project `@pvproapps/pharmasmart`.

- **Sell** — search or scan (camera), cart, prescription fields for scheduled
  drugs, Cash/UPI/Card/Credit, WhatsApp bill. Prices always come from
  `POST /sales/quote`; Complete stays disabled until the quote matches the cart.
- **Voice note** (branch admins) — speech stops itself after 2 s of silence and
  saves to Pending Sales; Undo discards it.
- **Stock** — search/scan, low and expiring filters, same-salt substitutes.
- **More** — language, pending sales, customer dues with WhatsApp reminders,
  and the full website in a WebView (signed in; rotated tokens are copied back).
- **Offline** — a branch admin's sale or voice note made without internet is
  kept on the phone and posted to Pending Sales when back online, so it is
  priced and stock-checked when acknowledged. Other roles see "Offline".

```bash
cd mobile
npx tsc --noEmit && npx expo lint          # checks
eas build -p android --profile preview     # installable APK (internal)
eas build -p android --profile production  # .aab for Google Play
```

**Over-the-air updates (from app 1.0.2):** JavaScript-only changes (screens,
text, logic) reach installed phones without a new APK:
```bash
cd mobile
eas update --channel preview --message "what changed"      # phones on the preview APK
eas update --channel production --message "what changed"   # Play Store build
```
Phones download the update on the next launch and use it from the launch
after. An update only reaches builds with the same `version` (runtime policy
`appVersion`); anything that changes native code (new Expo modules, app.json
plugins, permissions, icons) needs a new build with a higher `version`.

The API address is `expo.extra.apiUrl` in `app.json`. Bump `version` and
`android.versionCode` for every Play Store upload.

## National drug list (NRCeS DISB)

1. Download *Drug Information Service Bundle (DISB)* from https://www.nrces.in/services/national-releases (free, registration form) and extract it next to the repo (folder is git-ignored).
2. Install Java 17: `sudo apt-get install openjdk-17-jdk-headless` (the JDK is needed for the export step).
3. Run it on localhost only:
   `pm2 start java --name disb --cwd <DISB folder> -- -Xmx1g -Dserver.address=127.0.0.1 -Dserver.port=9090 -jar disb-1.25.jar && pm2 save`
4. Export the search file: `ops/disb/export.sh <DISB folder>` → `<DISB folder>/medicines.tsv`.
5. In `backend/.env`: `DRUG_DB_BASE=http://127.0.0.1:9090` and `NATIONAL_INDEX_FILE=<DISB folder>/medicines.tsv`, then `pm2 restart pharma-backend`.

For a new DISB release, repeat steps 1, 3 (new folder/jar) and 4, update the two paths and restart. The backend reloads the search file whenever its modification time changes.
