## 2027-01-02: Pay and close, one screen per salary month (branch `feat/payroll-pay-and-close`; no SQL)

- Owner's request, step 2 of the payroll review.
- New screen at `/payroll/results/[periodId]/pay`: record everybody's payment together on one date, see what each one leaves, then close the month.
- A month can be closed only when every payment is recorded; ₹0 counts. The server enforces it.
- The Lock buttons in Payroll Runs and on the month's page now open this screen.
- A payment is not saved if that person's Salary Payable changed while the screen was open, or if somebody recorded it first.
- No saved payslip, payment or month is changed by this release.
- **Rollback:** revert the commit.
