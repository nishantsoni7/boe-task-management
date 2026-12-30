# 2026-12-30: The punch-in strip leaves out people who are not tracked (branch `fix/punch-strip-not-tracked`)

The red "No punch-in recorded for you today" strip on the Modules page showed for anyone with a Machine ID, even when
"Payroll and attendance active" was unticked for them (owners and partners who are not regular employees). The strip
now says nothing, green and amber included, to a person switched out of Attendance & Payroll.

- To use it: Attendance & Payroll, Employees, Edit, untick "Payroll and attendance active". The Machine ID can stay.
- `src/lib/minop/punchStrip.ts` reads `payroll_active` and asks `participatesInPayroll`, the same rule as the Today tab.
- No migration. Rollback: revert the pull request.
