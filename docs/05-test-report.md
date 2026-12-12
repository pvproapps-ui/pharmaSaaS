# PharmaSmart — Test Report (E)

Run on 2026-10-11 against the final code. Commands: `cd backend && npm run test:e2e`
(throwaway PostgreSQL cluster + API from source + local mocks for the Claude API
and Razorpay; the production database is never touched) and `npm run test:unit`.

## Results
| Suite | Checks | Result |
|---|---|---|
| 01 core (auth, masters, sales, returns, credits, roles, tenant isolation) | 97 | 97 pass |
| 02 enterprise (Schedule H/H1 incl. prescriber address, controls, cancel, expenses/P&L basis, POs, expiry, import, GST) | 40 | 40 pass |
| 03 quick sales (voice notes → pending sales) | 23 | 23 pass |
| 04 barcode & WhatsApp sharing | 16 | 16 pass |
| 05 substitutes & onboarding | 12 | 12 pass |
| 06 ledger integrity, concurrency, idempotency, quarantine/recall, counts, transfers, read-only subscription | 59 | 59 pass |
| 07 expiry centre, purchase plan, profitability = P&L, cash shifts, payment reconciliation | 38 | 38 pass |
| 08 insights and Ask PharmaSmart (mock model; tool scoping) | 26 | 26 pass |
| 09 CRM consent/loyalty/reminders, bill scan validation, supplier codes, entitlements, Razorpay, import dry runs | 56 | 56 pass |
| **End-to-end total** | **367** | **367 pass** |
| Unit: forecasting & supplier return window | 8 | 8 pass |

Browser walk-throughs (Playwright, desktop 1366px and phone 390px, seeded test data):
Expiry Centre, Purchase Plan, Stock Ledger, Stock Counts, Transfers, Reports →
Profitability, Finance, POS (open/close till, short by ₹10), quarantine + release,
count post, transfer dispatch, ledger still balanced, Insights, Customer Care,
customer profile, contact import dry run, supplier performance, scanned bills,
price history, loyalty settings saved, Subscription page + tax invoice, master plan
features — all passed, no page errors, no horizontal scroll on phone.

Builds: backend `tsc` clean; frontend `tsc` + `vite build` clean; Android app
`tsc --noEmit` clean, `expo lint` 0 errors (3 pre-existing warnings), `expo-doctor` 21/21.

## Notable checks (what is proven, not assumed)
- After every workflow in suites 01–09, `GET /inventory/reconcile` reports the ledger equals stock for every medicine and batch.
- Two simultaneous returns / cancels / verify callbacks → exactly one takes effect.
- Same `Idempotency-Key` three times in parallel → one invoice; a failed request frees its key.
- Product-level profitability sums to the P&L gross profit (also by category, manufacturer, supplier).
- The assistant answers profit questions with exactly the P&L report's figures; branch B's question returns branch B's books; only the 10 read-only tools are offered; malformed tool input and over-wide date ranges are rejected before execution.
- Forged Razorpay signatures (checkout and webhook) and a paid amount that differs from the order do not activate anything.
- Expired subscription: can log in, read and export; cannot write (402).
- Scanned bill: kept outside the public uploads folder, served only to its branch; failed reads are recorded as FAILED and never become purchases.

## Security review summary
| Area | Status |
|---|---|
| Tenant isolation | Every new endpoint scopes by `getBranchId`; cross-branch checks in suites 06–09 (insights, CRM history, bills, invoices, recall, transfers, assistant tools). |
| Authorization | Role guards server-side on all new routes; plan features enforced server-side (`requireFeature`). |
| Input validation | Zod on create endpoints; whitelisted SQL dimensions; parameterised raw SQL only. |
| Payments | Server-side pricing; HMAC-SHA256 signature checks with constant-time compare; raw-body webhook verification; row lock on activation. |
| Files | Bill uploads type/size-limited (8 MB, images/PDF), stored privately, path-checked on read. |
| AI | No database access for the model; branch pinned by closure; prompt says tool text is data, not instructions; 40 questions/user/hour; questions and answers logged in `assistant_logs`. |
| Sessions | Unique `jti` per token; refresh rotation unchanged. |
| Dependencies | `npm audit fix` applied (fixed critical proxy-addr, compression, body-parser, morgan, tmp, axios, form-data, follow-redirects, postcss, nanoid). Remaining: backend nodemailer (SMTP name option — not user-controlled here), exceljs/uuid (v3/v5 buffer API unused), qs (via express); frontend tailwind/braces/chokidar/micromatch (build-time only, not shipped), react-router open-redirect advisories (needs v7 major upgrade; the app never navigates to user-supplied URLs). Track for the next dependency upgrade. |

## Known limitations
- Live Claude features (Ask PharmaSmart, bill reading) are verified against a mock API only; they need `ANTHROPIC_API_KEY` and a real-world trial.
- Razorpay verified against a mock gateway; a test-mode transaction with real keys is required before going live.
- Offline billing: the Android app keeps offline sales as Pending Sales (re-priced and stock-checked by the server on acknowledgement) — offline *invoicing* with local invoice numbers is deliberately not done, to avoid conflicting stock and invoice numbers across devices. The website is online-only.
- Drug interaction/contraindication warnings are not implemented (no licensed clinical dataset).
- Delivery-order tracking and distributor APIs/marketplace are not implemented (no supplier integrations available).
- New pages are in English with Telugu/Hindi menu labels; full page translation of the new screens is pending.
- Compliance features follow the Drugs Rules as researched (H1 register fields, 3-year retention) but need review by a qualified pharmacist/legal adviser; the app does not claim legal compliance.
