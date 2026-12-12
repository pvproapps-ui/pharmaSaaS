# PharmaSmart — Feature Audit (A)

Audit date: 2026-10-11. Baseline: `npm run test:e2e` → 187/187 checks passing
(suites 01–05) before any change in this round.

Status key: **V** fully implemented & verified by tests · **I** implemented, needs
improvement · **P** partial · **UI-** UI without backend · **BE-** backend without
UI · **M** missing · **B** blocked (external credential / business or legal decision).
"Final" is the status after this round of work (see 03-changelog.md, 05-test-report.md).

Architecture in one paragraph: Express + TypeScript + Prisma/PostgreSQL backend
(`backend/src`), React/Vite/Tailwind website (`frontend/src`), Expo Android app
(`mobile/`). A **Branch** is the tenant: every business row carries `branchId`,
and `getBranchId(req)` forces branch users onto their own branch. MASTER_ADMIN is
the platform operator. Roles: BRANCH_ADMIN > MANAGER > SALESMAN.

## 3.1 Pharmacy & organisation

| Requirement | Was | Evidence | Gap / change | Final |
|---|---|---|---|---|
| Registration & onboarding | I | `POST /branches` (master), onboarding checklist `/settings/onboarding` | Self-signup intentionally not offered (sales-led). | V |
| Organisation / multi-branch owner | M | Branch = tenant, no grouping | Add `Organization` grouping so one owner's branches can transfer stock and get consolidated reports. | new |
| Profile, GST, licences | V | Branch.gstNumber, drugLicenseNo, stateCode, panNumber | — | V |
| Staff & roles | V | employee.controller, ROLE_RANK, e2e "Roles"/"Security" | — | V |
| Subscription plans, trial, renewal, expiry | P | plans/renew/referrals; cron ACTIVE→GRACE→EXPIRED | **Defect:** an expired subscription locked the pharmacy out of all its data (no read or export) — expiry should mean read-only + export, never lock-out. | fixed |
| Tenant isolation | V | `getBranchId`, `requireOwnBranchParam`; e2e cross-branch checks | Extend tests to every new endpoint. | V |
| Audit history | V | AuditLog + `/audit-logs` page | — | V |

## 3.2 Medicine master

| Requirement | Was | Evidence | Gap / change | Final |
|---|---|---|---|---|
| Name/generic/strength/form/pack | V | Medicine.genericName, strength, form, boxSize | — | V |
| Barcode, HSN, GST, manufacturer, schedule | V | Medicine fields; barcode uniqueness (suite 04) | — | V |
| Prices, discount, margin | V | tradePrice/mrp/discount; substitutes margin | — | V |
| Batch expiry & numbers | V | MedicineBatch | add batch **status** (quarantine/recall) | improved |
| Duplicate detection | P | barcode duplicate blocked | Name+strength+form duplicate warning on create/import. | improved |
| Alternatives | I | `/medicines/:id/substitutes` (same salt+strength+form, in stock) | Must say "pharmacist review required", never auto-substitute. Salt matching is text-based — labelled as such. | improved |
| Supplier product codes | M | — | `SupplierProduct` mapping; used by bill scan matching. | new |
| Bulk import/export | I | `/medicines/import`, `/export/inventory` | No dry-run; add preview + per-row errors. | improved |

## 3.3 Billing / POS

| Requirement | Was | Evidence | Gap / change | Final |
|---|---|---|---|---|
| Fast search, barcode, shortcuts | V | NewSalePage F2/F3/F6/F8/F9, camera scan | — | V |
| Payment modes | V | CASH/UPI/CARD/CHEQUE/CREDIT/MIXED | — | V |
| GST, MRP-inclusive pricing, IGST | V | `quoteSale` (pricing.utils), e2e "GST" | — | V |
| Discounts & max discount | V | maxDiscountPercent | — | V |
| Credit, partial payment, dues | V | SalePayment, CustomerLedger, e2e "Credits" | — | V |
| Returns, cancellation | I | `saleReturn`, `cancelSale` | **Defect:** two simultaneous returns (or cancels) of one invoice both passed the "already returned" check → double restock/refund. Need a row lock. | fixed |
| Invoice print & WhatsApp share | V | receipt settings, `/sales/:id/share` (suite 04) | — | V |
| Cashier shifts / cash reconciliation | P | daily `Closing` only | Per-cashier shift: opening cash, expected vs counted, variance. | new |
| Invoice numbering | V | InvoiceSequence per branch/prefix/FY | — | V |
| Concurrency & stock consistency | V | conditional decrements in `deductStock` | Explicit-batch sale did not check batch status. | improved |
| Idempotent create | M | — | Retried POST /sales could double-bill. Add `Idempotency-Key`. | new |

## 3.4 Inventory

| Requirement | Was | Evidence | Gap / change | Final |
|---|---|---|---|---|
| Batch-wise qty, FEFO | V | MedicineBatch, quoteSale FEFO | — | V |
| Adjustments | V | StockAdjustment | — | V |
| Purchase/sale returns | I | see 3.3 | Purchase return & write-off read-then-write → race. | fixed |
| Damaged / quarantined / recalled | M | only `isActive` | Batch status QUARANTINED / RECALLED / RETURN_PENDING, not sellable. | new |
| Inter-branch transfer | M | — | Dispatch → receive, within one organisation. | new |
| Physical stock count | M | — | Count sessions → variance → adjustments. | new |
| Reorder levels, low stock | V | reorderLevel/shortStock, alerts | — | V |
| **Inventory ledger** | M | 9 code paths change stock, none writes a movement | `StockMovement` row for every change (source, user, branch, reason, cost). | new |
| Valuation & movement history | P | stock report at trade price | Valuation at batch cost; per-medicine movement history. | improved |

## 4. Differentiators

| Requirement | Was | Gap / change | Final |
|---|---|---|---|
| 4.1 Expiry centre | P — expiry summary, write-off, expiry export | 30/60/90/180 buckets with cost at risk; by supplier/category; supplier return eligibility (supplier return window); quarantine; recorded losses from the ledger; "recovered" only when a return/transfer/sale movement proves it. | new |
| 4.2 Forecast & purchase plan | P — 30-day ×1.5 rule | Velocity (90d + 30d trend), lead time, safety stock, pack rounding, on-order, budget cap, confidence & data warnings, dead/slow stock; approve → PO. | new |
| 4.3 Invoice OCR | P — Claude bill reader, review screen, matching | Keep source file, processing history, duplicate-invoice check, arithmetic validation, supplier codes; provider interface. Live AI needs `ANTHROPIC_API_KEY` (**B**). | improved |
| 4.4 Profitability | I — P&L with batch COGS, returns, GST, expenses | Write-off losses, product/category/manufacturer/supplier profit, payment-mode reconciliation, net profit labelled "from recorded expenses". | improved |
| 4.5 Offline billing | P — Android app queues offline sales as Pending Sales; server re-prices on acknowledgement | Idempotency keys on queued notes; sync status; documented policy. Website stays online-only. | improved |

## 5–11

| Requirement | Was | Gap / change | Final |
|---|---|---|---|
| 5.1 Ask PharmaSmart | M | Claude with read-only, branch-scoped report tools; no write actions; figures come from tools. Needs `ANTHROPIC_API_KEY` (**B** for live use). | new |
| 5.2 Insights | M | Rule-based insights (stock-out, overstock, expiry, price change, discount, adjustment spikes, duplicates) with severity/evidence/status. | new |
| 6 Rx capture & H1 register | I — schedule register, Rx fields enforced | H1 register must show **prescriber address** (Rule 65(3)(h)); prescription image upload; recall/quarantine. Legal review still required (**B**). | improved |
| 6 Drug interactions | M | No trustworthy licensed dataset available → **not implemented** (no fabricated warnings). | B |
| 7 CRM consent, loyalty, refills | P — customers, dues, WhatsApp click-to-send | Consent flags with timestamps; loyalty (off until the pharmacy sets rules); opt-in refill reminders; purchase history. Automatic WhatsApp sending needs a WhatsApp Business provider (**B**); messages are never shown as "delivered". | new |
| 8 Supplier framework | P — POs, receive against PO, supplier ledger, payments | Supplier codes, price history, lead time/return window, performance (on-time, fill rate). Distributor APIs/marketplace **B**. | improved |
| 9 Multi-branch | P | Organisation grouping, transfers, consolidated report for master admin. | new |
| 10 Import/migration | P — medicine import | Dry-run preview for medicines; supplier & customer import; error report. | improved |
| 11 Subscription & payments | P | Read-only on expiry, feature entitlements per plan, payment history; Razorpay order+webhook verification (**B** until keys). | improved |
| 13 Security | I | See 04-test-report security section. | improved |
