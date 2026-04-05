# VizagSmart - Setup Guide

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
npm run db:migrate

# Start dev server
npm run dev
```

Backend runs on: http://localhost:5000

**Master Admin credentials (from .env):**
- Email: admin@pharmacysaas.com
- Password: Admin@123456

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
