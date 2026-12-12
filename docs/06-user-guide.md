# PharmaSmart — What's New: User Guide (F)

## Pharmacy owner (Branch Admin)
- **Ask PharmaSmart** (menu): ask about your business in plain words — "Which medicines run out this week?", "Compare this month with last month", "Purchase plan within ₹25,000". Answers come only from your own reports and say which report and period they used. It cannot change anything. The **Insights** tab lists automatic findings (stock-out risk, expiring stock, price jumps, unusual discounts, margin drops, duplicate products, unusual stock removals, short deliveries) with the numbers behind each — mark them reviewed, resolved or dismissed.
- **Subscription** (menu): your plan, what it includes, renew or upgrade online (Razorpay), payment history and GST invoices. If a subscription lapses you can still see and export everything; new sales and stock changes wait until you renew.
- **Settings → GST, Billing & Loyalty**: salesman discount limit, purchase budget and stock cover days, loyalty rules (off until you switch it on), reminders per customer per week.
- **Recalled batch released**: only the owner can put a recalled batch back on sale (logged in the Audit Log).

- **Finance → Day book**: *Start day* opens with yesterday's closing balance (change it only with a note). Through the day it shows: opening + sales received (cash, UPI, card, cheque, split) + credit dues collected − refunds − expenses − payments to suppliers = closing balance, by payment mode. Credit sales count only when collected; purchases only when you pay the supplier. *Close day* (managers) — all tills must be closed first; optionally enter the actual balance to record a difference. Only the owner can reopen the last closed day, with a reason.
- **HR & Payroll** (menu): *Salary setup* (basic, HRA, allowance, PF/ESI, professional tax, weekly off, bank details), *Advances & adjustments* (advance paid now and recovered monthly; bonus, incentive, fine…), *Payroll* (choose month → Generate → check → Finalize → Pay; paying books the salary as an expense; finalized months lock attendance). Each payslip can be printed or saved as PDF.

## Pharmacist / manager
- **HR & Payroll → Attendance**: mark everyone for a day in one screen (P, A, ½, paid/unpaid leave, holiday, weekly off; *Rest present* fills the rest), or view the month register. Employees' own check-ins show here.
- **Finance → Cash till shifts**: who handed cash to whom, and whether it was received in full (red = the receiver got less).
- **Inventory → Expiry Centre**: stock expiring in 30/60/90/180 days valued at cost, what will probably not sell in time (an estimate), which suppliers will still take it back, and buttons to quarantine, mark for return, return now, write off, or send to another branch of yours. "Losses & recoveries" shows only what the stock ledger proves.
- **Recall a batch**: enter the batch number and notice; every batch with that number stops selling and you get the list of invoices (customer, phone) it was sold on.
- **Purchases → Purchase Plan**: reorder suggestions from your own sales (with confidence), stock-out dates, dead and slow stock. Adjust quantities, tick what to buy, create draft purchase orders. New products with little history get no invented forecast.
- **Scan supplier bill** (New Purchase): the bill is read, matched, and checked — duplicate invoice, totals that don't add up, past or short expiry, missing batch, rate above MRP. Nothing is saved until you save; the original bill is kept (Purchases → Scanned supplier bills). Products are matched by the supplier's own names from your earlier bills.
- **Inventory → Stock Counts**: start a count (all, a category or a rack), enter what is on the shelf (staff can help), then post — only counted lines change stock.
- **Inventory → Stock Ledger**: every stock change with who, when, why and the bill/invoice; "Books balance?" check.
- **Reports → Profitability** (by product, category, brand, supplier) and **Payment Modes** (cash/UPI/card in and out).
- **Suppliers**: lead time and expiry-return days on each supplier; **Performance** (fill rate, delivery days, returns, their product codes); **Import** suppliers from Excel/CSV (check first, then import).
- **Medicines**: ₹ icon = purchase prices by supplier with the cheapest recent one; clock icon = that medicine's stock movements.

## Cashier / salesman
- **POS → Open till** with the cash in the drawer; the bar shows the cash expected. **Close till** with the count — the difference is recorded — and choose who you hand the cash to (next cashier or manager).
- **Receiving a handover**: the POS shows "*name* handed you ₹… — acknowledge". Count it and confirm; if it is different, enter what you got and why. You can then open your till with that cash.
- **Start day**: if the day has not been started, the POS shows *Start day* (opens with the last closing balance).
- **HR & Payroll → My attendance & pay**: check in when you arrive and out when you leave; see your month, your payslips (print/PDF) and any advance balance.
- **Schedule H1**: patient, doctor, prescriber address and Rx number are required (H1 register).
- **Loyalty**: if switched on and the customer has points, type the points to redeem.
- **Repeat order**: from a customer's profile → Purchases → Repeat.
- **Customers → Profile**: record what the customer agreed to (WhatsApp, SMS, offers). Reminders and offers are only for customers who agreed.
- Retrying "Complete sale" after a network error never bills twice.

## Customer Care (managers)
Refill reminders due (one tap opens WhatsApp with the message — logged as *prepared*, since delivery cannot be confirmed), customers who stopped coming (invite only those who agreed to offers), repeat-customer rate and loyalty points outstanding.

## Multi-branch owners
PharmaSmart support groups your branches into one organisation. Then **Inventory → Branch Transfers** sends stock (earliest-expiring sellable stock, same batch and cost) — it leaves on dispatch and arrives when the other branch presses Receive. The Expiry Centre suggests transfers to branches that sell a near-expiry product faster.

## Platform administrator (Master Admin)
- **Branches → Organisations**: group one owner's branches (never different owners).
- **Subscription Plans**: tick which paid features each plan includes (the server enforces it); prices, GST rate and promotions stay configurable.
- Payments: set the Razorpay keys and webhook (see SETUP.md) — until then pharmacies are asked to contact support to renew.

## Android app 1.0.1
Same rules as the website for H1 prescriptions; sales and offline notes can't be duplicated by retries.
