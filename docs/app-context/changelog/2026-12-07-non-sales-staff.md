# 2026-12-07 — Attendance: factory and operations staff are listed as Non Sales

The Employee directory opened with a yellow box of more than a hundred "Machine IDs not linked to anyone". Almost all of them are factory and operations staff, who punch on the same machine and are not BOE One employees.

**What changed**

- **A Non Sales list.** Each of those people now has a name against their Machine ID. They are not BOE One employees: no payroll, no late marks, no leave, and they do not appear in task or member lists.
- **Employee directory.** A fourth tab, **Non Sales**, next to Active, Inactive and All. The page still opens on Active, as before. A Machine ID that punches and has no name yet shows there as "Name not known".
- **The yellow box is one line.** It now counts only the IDs nobody has a name for, and opens on a click.
- **Today.** Factory punches no longer show as warnings. A closed **Non Sales staff** section under the staff table shows each person's first and last punch for the chosen day, and the active staff who did not punch.

A warning still appears on Today when a punch comes in on the ID of a BOE One person marked inactive.

**Database change**

Migration `20270928000000_minop_non_sales_staff.sql` adds one new table, `minop_non_sales_staff` (Machine ID, name, type, department, active). It is closed to the browser: only the admin screens read it, through the server. No existing table, column or row changes.

The names are loaded from the owner's staff sheet straight into the database, not through GitHub, because the repository is public. Salaries and bank details in that sheet are not loaded.

**Not built**

Adding or editing a Non Sales person on screen, uploading a new staff sheet, and a month view per person. A new joiner shows as "Name not known" until the list is reloaded.
