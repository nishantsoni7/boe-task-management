# 26 Dec 2026: employee status and tracking

- Edit in the Employee directory opened with "Payroll active" ticked whatever was saved, and Save then turned it back on and cleared the employment type and payroll notes. The list now returns those fields (payroll notes to admins only).
- Edit has an "Account active" switch for people who have left. It uses the existing `/api/toggle-active`.
- Someone with an open account but no payroll and attendance shows "Not tracked", not "Active".
- The machine day (Today, Month register) no longer lists people who are not tracked, and their punches raise no warning.
- No SQL. Rollback: revert the pull request.
- Dossiers 03, 04.
