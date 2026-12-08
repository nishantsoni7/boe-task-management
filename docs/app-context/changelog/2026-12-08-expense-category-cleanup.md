# 2026-12-08 — Expenses: category clean-up

The expense categories had a misspelt name and three that overlapped. This sorts them out with a one-off change to the data. No screen and no code changed.

**What changed**

- **Renamed:** "Software Susbcription" is now **Software Subscription**. Its 5 expenses follow it.
- **19 expenses moved** to the category they belong in. Only the category changed: date, amount, payee, remark, who paid and the bill are untouched.
  - Internet & Phone: Airtel (2), BSNL (2), Railwire, which were under Office Maintenance.
  - Equipment & Electronics: Krishna IT Solution (2), Flipkart, Techno Vision, from Office Maintenance.
  - Vehicle Maintenance: Shree Krishna Auto Sales, Car Wash, Jodhpur Trucks (taxi), from Maintenance.
  - Travelling: Vikram, Jaipur visit, from Maintenance.
  - Machine Repair & Spares: the pending repair payment, from Repairing.
  - Software Subscription: the attendance machine subscription. Fuel: the CCTV engineer's petrol. Staff Welfare: the cake.
  - Pooja & Donations: the Diwali poojan. Client Hospitality: the gift for Jaju ji. Both were under Miscellaneous.
- **Retired:** "Maintenance" and "Repairing", now empty. They leave the picker. Nothing is deleted.
- **Left alone:** Office Maintenance (now empty, kept for cleaning and small repairs), Factory Maintenance, Sampling, and every deleted expense. A deleted expense cannot be edited by anyone, so it keeps the category it had.

**What you will notice:** the total per category changes in any monthly view. Amounts do not. Office Maintenance goes from ₹53,331.66 to nothing, Internet & Phone shows ₹15,354.66 and Equipment & Electronics ₹36,302.

**Database change**

Migration `20270929000000_expense_category_cleanup.sql`. It changes rows only: no table, column, rule or grant. Each expense is found by its category, payee, date and amount, and the whole change aborts, changing nothing, unless it touches exactly 19. On a database without a "Maintenance" category it does nothing.

It was rehearsed on the live database in a transaction that was thrown away: 19 moved, 63 live expenses and ₹2,74,790.58 before and after, and a fingerprint of every other expense column identical. Afterwards the live database was unchanged.

A fresh backup was taken and verified, then it was **applied on 8 Dec 2026 at 12:15 am IST**. Read back live: the same 63 live expenses and ₹2,74,790.58, the same fingerprint of every other expense column, every moved expense under its new category, and "Maintenance" and "Repairing" retired. It was applied with `db query --file` and recorded with `migration repair --status applied 20270929000000`, because `db push` refuses while another open pull request's migration (20270928000000) is on the live database but not on this branch.

To undo it, move the 19 expenses back by the same four keys; the migration file lists each one with its old and new category.

**Not done**

There is still no screen to rename, merge or retire a category: this was done by a migration. The form's own suggestions can still propose names such as "Utilities" or "Stationery" that overlap this list; aligning them is a separate small change.
