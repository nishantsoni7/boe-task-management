## 2027-01-02: Salary advances, recovered in monthly EMIs (branch `feat/salary-advances`; migration `20271102000000`)

- Owner's request and "Yes, build it". New tab Payroll, Advances: give an advance, choose the number of EMIs and the first salary month, and see given, recovered and balance, EMI by EMI.
- Generating a month's salary deducts that month's EMI. The payslip says "Advance EMI 1 of 4", when the advance was taken and what is left.
- Skip moves one EMI to the end. An advance entered by mistake can be cancelled until an EMI is deducted.
- An EMI can no longer be deleted from Monthly Preview; that would leave the advance short.
- **Apply the migration before merging:** the payslip reads the new column.
- **Not built:** interest, requests and approvals, early cash repayment, bank links, leavers' settlement.
- **Rollback:** revert the commit first, then the steps in the migration header.
