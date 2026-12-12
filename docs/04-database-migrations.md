# PharmaSmart — Database Migrations (D)

All migrations are Prisma SQL files in `backend/prisma/migrations/`. Each one
only adds tables, columns (nullable or with defaults), enums, indexes or a
sequence — nothing is dropped or rewritten — so the previous build keeps
working against the new schema if a rollback of the application is needed.

| Migration | Adds | Backfill |
|---|---|---|
| `20261012_inventory_ledger` | `stock_movements`, `idempotency_keys`, `organizations`, `stock_transfers(_items)`, `stock_counts(_items)`; `branches.organizationId`; `medicine_batches.status/statusReason/statusChangedAt`; `sales.doctorAddress`; enums BatchStatus, MovementType, TransferStatus, StockCountStatus | One `OPENING` movement per batch with stock and one for each medicine's unbatched remainder, so the ledger equals current stock; `sales.doctorAddress` from the doctor record where known |
| `20261013_expiry_planning_shifts` | `cash_shifts`; `suppliers.returnPolicyDays/leadTimeDays`; `medicines.minOrderQty`; `branch_settings.purchaseBudget/safetyStockDays/coverDays`; `sale_returns.refundAmount/refundMode` | none (old returns keep refundAmount null and are excluded from refund totals) |
| `20261014_insights_assistant` | `insights`, `assistant_logs` | none |
| `20261015_crm_loyalty` | consent + `loyaltyPoints` on customers; loyalty/reminder settings; `loyalty_entries`, `refill_reminders`, `message_logs` | none (loyalty is off by default) |
| `20261016_supplier_codes_bill_scans` | `supplier_products`, `bill_scans` | none |
| `20261017_entitlements_payments` | `subscription_plans.entitlements` (null = all features), `subscription_payments`, sequence `subscription_invoice_seq` | none (existing plans keep every feature) |
| `20261129_daybook_handover_hr` | `business_days`; handover columns on `cash_shifts`; `sales.paidAtSale`; `employee_profiles`, `attendances`, `salary_advances`, `pay_adjustments`, `payslips`; enums DayStatus, HandoverStatus, AttendanceStatus, AdvanceStatus, PayItemType, PayslipStatus | `sales.paidAtSale` = paidAmount + refunds − collections recorded against that invoice. Collections that settled several bills at once cannot be attributed, so those invoices may show a little more taken at the counter for past dates; new invoices are exact |

## Commands
```bash
cd backend
bash ../ops/backup-db.sh                 # always first: custom-format dump in /home/sysadmin/pharmaSaaS-backups/db
npx prisma migrate status                # what is pending
npx prisma migrate deploy                # apply (never `db push` on production)
```
Generating a new migration (developers): change `schema.prisma`, then
`npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <throwaway db> --script > prisma/migrations/<name>/migration.sql`,
review the SQL, and run `npm run test:e2e` (applies all migrations to a fresh cluster).

## Rollback
1. Application: restore the previous `backend/dist` and `frontend/dist` from
   `/home/sysadmin/pharmaSaaS-backups/<timestamp>/` and `pm2 restart pharma-backend`.
   Because every change is additive, the old build runs on the new schema.
2. Data (only if a migration itself damaged data): stop the API, then
   `pg_restore --clean --no-owner -d pharmacy_saas <dump taken before the deploy>`.
   This loses anything recorded after the dump — prefer fixing forward.

## Applied to production
2026-10-11 06:29 UTC (ledger, expiry/planning/shifts) and 06:59 UTC (insights,
CRM, supplier codes/bill scans, entitlements/payments), each after a database
dump (`pharmacy_saas_20261011-0628.dump`, `pharmacy_saas_20261011-0659.dump`).
