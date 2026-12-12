# PharmaSmart — Implementation Plan (B)

Order follows risk: correctness and data integrity first, then core workflows,
then differentiators. Every step: additive Prisma migration, e2e tests, build,
then deploy with a database backup (`ops/backup-db.sh`) and dist backup.

| # | Priority | Work | Main files | DB | Acceptance |
|---|---|---|---|---|---|
| A | P0 | Race fixes (return, cancel, purchase return, write-off); subscription read-only mode; idempotent `POST /sales` & `/pending-sales`; batch-status check on explicit batch | sale.controller, purchase.controller, batch.controller, middleware/subscription, sale.service | `IdempotencyKey` | Parallel duplicate return/cancel → only one succeeds; expired branch can read/export but not write; same key twice → one invoice |
| B | P0 | Inventory ledger + batch status + quarantine/recall + stock count + transfers | utils/stock.ledger.ts, every stock path, inventory.controller, transfer.controller | `StockMovement`, `BatchStatus`, `StockCount*`, `Organization`, `StockTransfer*` | Sum of movements per medicine = `instock`; quarantined batch not sellable; transfer moves stock A→B once |
| C | P1 | Expiry centre | expiry.controller, ExpiryCentrePage | Supplier.returnWindowDays | Buckets & value match batch data; loss figures only from movements |
| D | P1 | Purchase planning engine | utils/forecast.ts, planning.controller, PurchasePlanPage | Supplier.leadTimeDays, Medicine.minOrderQty | Known sales history → expected suggestion; low history → "insufficient data", no number |
| E | P1 | Profitability | report.controller (+profitability) | — | Product profit sums to P&L gross profit |
| F | P1 | Cashier shifts | shift.controller, POS banner | `CashShift` | Expected cash = opening + cash sales − cash refunds − cash expenses |
| G | P2 | Insights + Ask PharmaSmart | utils/insights.ts, assistant | `Insight` | Insights reproducible from data; assistant only via scoped tools |
| H | P2 | CRM: consent, loyalty, refill reminders, history | customer.controller, crm.controller | Customer consent fields, `LoyaltyEntry`, `RefillReminder` | No reminder for customer without opt-in |
| I | P2 | Supplier codes, price history, performance; OCR file retention & duplicate check | supplier.controller, billScan | `SupplierProduct`, `BillScan` | Duplicate supplier invoice no. flagged |
| J | P2 | Entitlements + Razorpay interface | middleware/entitlement, payment.controller | plan.features keys, PaymentRecord.gateway* | Feature off in plan → 403; webhook with bad signature → 400 |
| K | P3 | Import dry-run for medicines/suppliers/customers | import.controller | — | Dry run writes nothing, reports every row |
| L | P3 | Docs: changelog, migrations, test report, user guide | docs/ | — | — |

Risks: migrations on a live database (all additive, nullable or defaulted; a
`OPENING` movement per medicine is backfilled so the ledger reconciles from day
one); concurrency (row locks via `SELECT … FOR UPDATE`); AI features gated by
key and plan.
