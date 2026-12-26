# 26 Dec 2026: approving an attendance issue changes the salary

- Reporting an issue for a day now asks what happened, whether it was a company reason or a personal one, and how many minutes or the actual time.
- The admin list keeps company and personal reasons apart, oldest first, and marks anything waiting more than 2 days.
- Approve all of it, only some minutes, the real time, a full day, or reject with a reason. The deduction before and after is shown before saving.
- 30 minutes late with 15 approved deducts exactly the other 15.
- Salary already generated is recalculated at once; otherwise the approval is used when it is generated. A locked month must be unlocked first.
- The employee is told what was allowed. The payslip lists every issue, what was considered and what was not.
- Issues resolved earlier have "Apply to salary". Late and early requests get the same choice.
- Migration `20271071000000_attendance_issue_decisions.sql`: apply BEFORE the code.
- Dossiers 03, 05, 07.
