## 2027-01-02: Every salary screen ends at the same Salary Payable (branch `fix/payroll-figures-agree`; no SQL)

- Owner's request after the payroll review ("Yes, build step 1").
- The saved results list, the employee's own list, Monthly Preview, the salary report and raised issues now show the payslip's Salary Payable, with last month's balance and BOE Credits in it. They showed a figure without those.
- Monthly Preview's detail page uses the saved payroll rules. It used the built-in 5-hour limit, so it could differ from the list.
- EMIs and other adjustments stay in Monthly Preview after the month is generated.
- Payroll Runs marks a month when an adjustment was added after its payslips were generated.
- How Payroll Works, and its "Ask about your salary" assistant, state the saved rules.
- No saved payslip, salary or setting is changed.
- **Rollback:** revert the commit.
