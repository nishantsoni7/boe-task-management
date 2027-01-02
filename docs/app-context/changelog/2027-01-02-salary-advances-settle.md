## 2027-01-02: Salary advances, step 3: settle, history, warnings, own balance (branch `feat/payroll-advances-settle`; migration `20271105000000`)

- Owner's "Yes, build it". The last step of the payroll review.
- The form starts on the next salary not generated yet. It warns when a month's EMIs are more than the salary, counting other advances, or when no salary is set. It never blocks.
- Settle the balance: deduct all of it from the next salary, paid back outside salary, or written off. Always the whole balance, with a note; it asks once more first.
- Each advance has a history: who skipped or settled, when, and where the EMI moved.
- My Payroll shows an employee their own balance, next EMI and EMIs left.
- Somebody off payroll, or inactive, with a balance is marked "Left, balance due".
- **Found on the way:** making somebody inactive does not take them off payroll; only excluding them from payroll does.
- **Apply the migration before merging:** the ledger and the payslip read the new table. Skip fails on the old code between the two.
- **Not built:** part repayments, interest, requests and approvals, bank links.
- **Rollback:** revert the commit first, then the steps in the migration header.
