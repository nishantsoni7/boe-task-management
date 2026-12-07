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

It was rehearsed together with the load inside a transaction that was rolled back, then **applied on 7 Dec 2026 at 23:53 IST**. Reading it back: 168 names (158 people from the sheet, and the 10 old office IDs 3 to 12 marked "Old machine ID (not in use)"), closed to the browser, and the 22 BOE One accounts untouched. 31 Machine IDs that punch are not in the sheet (9001 to 9025 and 344 to 350); they show as "Name not known".

**Emp codes**

The same day, the Emp code of the 11 sales, design and partner accounts already linked to a Machine ID was set to the code in the staff sheet (for example BOE-017 became 129). The owner's own code stays TEST-001, because his permanent order-approval right is tied to it. The old machine's Excel codes are unchanged.

On 8 Dec, three more were set the same way: Rahul Soni 190 (he had no code), Aditya 289 and Ajaypal 264. The payroll download "Salary Sheet as per ERP" reads the Emp code at the moment of download, so its Employee Code column now carries the number-only code for everyone on payroll, for any month.

**Not built**

Adding or editing a Non Sales person on screen, uploading a new staff sheet, and a month view per person. A new joiner shows as "Name not known" until the list is reloaded.
