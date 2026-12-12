# PharmaSmart — Implementation Changelog (C)

Newest round first. Every item is covered by the automated tests listed in
05-test-report.md. All database changes are additive.

## 2026-11-30 — National drug list served locally (NRCeS DISB v1.25)
- drugdb.in, the public mirror the National list used, became an unrelated product; searches failed with "Internal server error". The official DISB v1.25 now runs on this server (pm2 `disb`, 127.0.0.1:9090, Java 17), and its 93,905 medicines are exported to a search file (`ops/disb/export.sh`) that the backend searches in memory (`NATIONAL_INDEX_FILE`). Bill short forms (SYP, SUSP, TAB, SR, 1GM…) match the national names.
- A source answering with a web page or bad JSON now gives a clear 502 message instead of a 500.
- nginx `/api/`: `client_max_body_size 10m` — phone photos of bills were refused with 413 (nginx default 1 MB).
- Tests: unit +1 (local search), e2e suite 11 +1 (HTML answer → 502).

## Round of 2026-11-29 — Day book, till handover, HR & payroll
Covered by `tests/e2e/12-daybook-handover-hr.test.mjs` (90 checks) and
`tests/unit/payroll.test.ts`. Migration `20261129_daybook_handover_hr` is additive.

**Defect fixed:** collecting a credit due raises that invoice's `paidAmount`, and the till
also counted the collection itself, so a credit bill settled during the same shift was
counted twice (and in any date-based cash book the collection also landed on the original
bill's date). New column `sales.paidAtSale` records what was taken at the counter; the
till and the day book use it.

- **Day book** `/day-book`: start day (opening balance carried from the previous close —
  or from the old daily-closing register for the first day; a different figure needs a
  note), live figures, close day, admin reopen (latest day only, with a reason), history.
  Closing balance = opening + sales received in every payment mode + credit dues collected
  − refunds − expenses − payments made to suppliers. Credit sales and unpaid (credit)
  purchases are not money and are not counted. Closing is blocked while any till is open;
  unacknowledged handovers are warned about. Optional actual closing → variance. Shared
  calculation in `utils/cashbook.ts` (`moneyFlow`), also used by the till.
- **Till handover** `/shifts`: close a till handing the cash to a colleague or the manager;
  the receiver acknowledges the amount (a different amount needs a note and is marked
  DISPUTED); an acknowledged handover can become the receiver's opening cash (once).
  `GET /shifts/handovers`, `GET /shifts/handover-candidates`, `POST /shifts/:id/acknowledge`.
- **HR & payroll** `/hr`: self check-in/out; managers mark attendance (bulk, month register);
  admins set salary structure (basic, HRA, other, PF, ESI, PT, weekly off, bank/PAN/UAN),
  pay advances (booked as a "Salary Advance" expense, recovered in instalments), add one-off
  earnings/deductions, generate draft payslips (calendar-day pro-rating; unmarked days as
  present or absent), finalize (locks the month, applies advance recovery), revert, pay
  (books a "Salaries" expense, so it appears in the day book). Calculation in
  `utils/payroll.ts` (pure, unit-tested). Printable payslip at `/hr/payslips/:id`.
- Finance page: the manual "Daily Closing" form is replaced by the day book; the misleading
  "Net cash flow" tile (which subtracted credit purchases) is gone; invoice/bill counts on
  the tiles now show (the report never returned them).
- Employees with payslips or advances cannot be deleted (deactivate instead).

## Round of 2026-10-11

## Defects fixed
| Defect | Effect before | Fix |
|---|---|---|
| Two simultaneous returns (or cancels) of one invoice both passed the "returnable" check | Stock restocked / money refunded twice | Row lock (`SELECT … FOR UPDATE`) on the invoice in `saleReturn` and `cancelSale` |
| Purchase return and batch write-off read a batch then wrote it | A parallel sale could push a batch negative | Conditional decrements via `removeStock`; lock on the batch for write-off |
| Expired subscription | Locked out of all data (no read or export) | Read-only mode: view + export allowed, writes return 402; login no longer refuses |
| Two sign-ins by one user in the same second | Second login failed (409) — identical refresh tokens | Random `jti` in every JWT |
| Retried "Complete sale" on a flaky network | Could create two invoices | `Idempotency-Key` on sales, returns, purchases, payments, pending notes, transfers; web POS and Android app send one key per bill |
| Batch cost recorded before purchase discount | Cost of goods overstated whenever there was a discount | Batch `purchasePrice` = net after discount, excl. GST (documented costing policy) |
| P&L net profit ignored stock losses | Net profit overstated | Write-offs and net adjustment/count losses deducted; basis stated on the report |
| Schedule H1 sale without prescriber address | Register incomplete (Rule 65(3)(h)) | Address required for H1 (from doctor record or typed); shown in the register |
| Explicit batch picked at POS was not checked for status | — (status did not exist) | Quarantined / recalled / return-pending batches cannot be sold |
| Medicine import treated same name + strength as a duplicate even in another form | Syrup skipped because a tablet existed | Duplicate key = name + strength + form |
| Shift/payment report counted a return twice | Expected cash wrong | "Collected at billing" = paid + later refunds; refunds listed once |

## New backend modules
- **Inventory ledger** `utils/stock.ledger.ts` (`recordMovement`, `addStock`, `removeStock`, `lockRow`); every stock path writes a `StockMovement` with source document, user, branch, reason and cost. `GET /inventory/movements`, `/inventory/reconcile`, `/inventory/valuation`.
- **Batch status**: `PATCH /batches/:id/status`, `POST /batches/recall` (lists invoices sold from the batch).
- **Stock counts**: `/stock-counts` (create snapshot, enter counts, post differences as COUNT movements).
- **Organisations & transfers**: `/organizations` (master), `/organizations/summary`, `/transfers` (dispatch → receive / cancel; same-organisation only).
- **Expiry centre**: `GET /expiry/overview` (30/60/90/180 buckets at cost, supplier return windows, transfer suggestions, ledger-proven losses/recoveries).
- **Purchase planning**: `utils/forecast.ts` (pure, unit-tested), `GET /purchase-plan` (budget, lead time, safety/cover days, MOQ, confidence, dead/slow/overstock).
- **Analytics**: `GET /reports/profitability?by=product|category|manufacturer|supplier`, `GET /reports/payments`.
- **Cash shifts**: `/shifts` (open, running expected cash, close with variance).
- **Insights**: `utils/insights.ts` (9 rule families), `/insights` (list, refresh, review/resolve/dismiss); nightly cron.
- **Ask PharmaSmart**: `utils/assistant.ts` — Claude tool runner with 10 read-only, branch-pinned tools; `/assistant/ask`, `/assistant/status`; audit log `AssistantLog`.
- **CRM**: consent fields + `PUT /crm/customers/:id/consent` (audited), loyalty (`utils/loyalty.ts`; earn/redeem/reverse), refill reminders, `MessageLog` (PREPARED, never "delivered"), `GET /crm/summary`, `/crm/customers/:id/history`.
- **Procurement**: `SupplierProduct` (learned supplier names/codes), `BillScan` (file kept privately, warnings, status), bill-reader provider interface, `GET /suppliers/:id/performance`, `GET /medicines/:id/price-history`.
- **Plans & payments**: `utils/entitlements.ts` (`requireFeature`), `SubscriptionPlan.entitlements`, Razorpay `/billing/checkout`, `/billing/verify`, `/public/razorpay/webhook`, GST invoices (`subscription_invoice_seq`).
- **Imports**: `?dryRun=true` for medicines; `POST /suppliers/import`, `POST /customers/import`.

## Website (frontend)
New pages: Expiry Centre, Stock Ledger, Stock Counts, Branch Transfers, Purchase Plan, Ask PharmaSmart (+ Insights), Customer Care, Subscription & Billing. New report tabs: Profitability, Payment Modes. New dialogs: customer profile (consent, purchases + repeat order, loyalty, reminders), supplier performance, purchase price history, contact import with dry run. POS: cash till bar, loyalty redemption, prescriber address for H1, repeat order, idempotent completion. Organisations panel (master), plan feature checkboxes (master), read-only/grace banner, menu hides features outside the plan. Telugu/Hindi menu labels for all new pages.

## Android app (1.0.1)
Idempotency keys on sales and offline-queue sync; prescriber address and Rx number rules for H1/X on the Sell screen; i18n synced.

## Tests added
`tests/unit/forecast.test.ts` (8), e2e suites `06-ledger-integrity` (59), `07-expiry-planning-finance` (38), `08-insights-assistant` (26), `09-crm-procurement-billing` (56); updated 02 (H1 address, P&L basis).

## 2026-10-14 — Free supplier-invoice reading (no AI needed)
- New Purchase → **Read supplier invoice** works without any API key: PDFs from billing software are read exactly from their text layer (pdf.js); scanned PDFs and photos with Tesseract OCR (English data bundled); Excel/CSV invoices cell by cell.
- `utils/invoiceParser.ts` finds the item table by its header words in any order/wording, splits columns by header position (wide product column, wrapped names joined), and reads numbers by arithmetic (qty × rate = value, value + GST = total) — restoring OCR-dropped decimal points and confirming rates; anything unconfirmed is listed for checking.
- Runs in an isolated child process (`billWorkerClient.ts` / `localBillWorker.ts`) with a 2-minute limit; a crash or bad file fails that bill only.
- Fixed: month-end expiry could be a day early (timezone).
- Tests: 5 unit tests on real fixtures (`tests/fixtures/`: photo, scanned PDF, digital PDF, CSV); 6 e2e checks through the API. Totals: 373 e2e + 13 unit, all passing.

## 2026-10-15 — Product Master, universal compositions, Generic vs Branded
- **Universal salts & compositions** (`molecules`, `compositions`, `composition_parts`): one shared list; a composition is salts + strengths, order-independent ("Clavulanic Acid 125mg + Amoxicillin 500mg" = "Amoxicillin 500mg + Clavulanic Acid 125mg"). 305 common salt names seeded; pharmacies add compositions while creating medicines (marked unverified), the master admin's are verified.
- **Product Master** (`master_products`, master admin curates; CSV/XLSX import with dry run): brand, composition, form, pack, company, Generic/Branded, schedule, HSN, GST, indicative MRP/PTR.
- **Add to my pharmacy**: tick products → own medicines with zero stock (plan medicine limit respected; no duplicates). New Purchase search also offers master products — "Add & buy" in one click.
- Medicines: composition picker in the form, `productType` (Generic / Branded-Innovator), composition search everywhere (`/medicines?search=amoxicillin 500`), filters by type/composition.
- Substitutes use the exact composition + form when linked (with a pharmacist-review note); old medicines can be linked in bulk from suggestions (Product Master → Link my medicines).
- Profitability report: by Generic vs Branded, and by composition.
- Dialogs now expose `role="dialog"` and a labelled close button (accessibility).
- Migration `20261018_product_master` (additive). Tests: e2e suite 10 (31 checks); totals 404 e2e + 13 unit.

## 2026-10-15 — National drug codes (NRCeS) in the Product Master
- Product Master → **National drug database**: search India's Common Drug Codes (NRCeS / C-DAC Pune, via the Drug Information Service Bundle at drugdb.in) and add brands to the master — or, for a pharmacy, straight into its own list (plan limit respected).
- Licence: content CC BY 4.0 (commercial use allowed with attribution; credit shown on screen and in API responses); SNOMED CT codes under the SNOMED CT Affiliate Licence extended to users in India (https://nrces.in/download/files/doc/License.txt).
- Compositions are matched by the national generic code (`compositions.snomedId`) and by salts + strengths, with Indian salt names (Acetaminophen → Paracetamol, Albuterol → Salbutamol…) and salt forms folded in only when the base drug is known (Pantoprazole sodium → Pantoprazole; Calcium Carbonate unchanged). A hand-typed composition and the official one meet.
- Imports re-read each medicine from the source by its code (never trusted from the browser); duplicates are skipped (`master_products.snomedId`).
- Not included in the national data: prices, pack sizes, HSN, schedule — the pharmacy's first purchase sets prices; the list shows "—" until then.
- The two local files `indian_medicine_data.json` / `updated_indian_medicine_data.csv` (Kaggle "A-Z Medicine Dataset of India", copied from 1mg) are **not** used and are git-ignored.
- Migration `20261019_national_drug_codes` (additive). Env `DRUG_DB_BASE` (default https://drugdb.in). Tests: e2e suite 11 (12 checks, mocked source), 2 unit tests; totals 416 e2e + 15 unit.
