# 2026-12-08 — Review Workflow: On hold, and notices to the employee

Sometimes a client posts a review but Google does not show it for a few days. Until now a reviewer could only approve or reject it. Rejecting meant the employee had to submit again, and nobody remembered to look later.

**What changed**

- **New button for the reviewer: "Not live yet: hold".** The review moves to a new **On hold** tab in Custom Submissions, with its own count. Pending Approval no longer shows held reviews.
- **Every 3 days the review comes back for a check.** The reviewer opens it and either approves it, rejects it, or presses **Still not live**. The sheet shows "On hold for 4 days · checked 2 times · next check 12 Dec 2026". After 10 days a red line suggests rejecting. Nothing is rejected automatically: the owner decides.
- **The employee sees it too.** Their own list shows **On hold**, explains that nothing is wrong with the review, and asks them to tell the client not to delete and repost it. If they can see it on Google, they press **It is live now** and the reviewers are told.
- **New notices** (bell and phone):
  - to the employee when their review is approved (with the credits), rejected, or put on hold;
  - to the reviewers when an employee says a held review is live now;
  - to each reviewer once a day at 9:30 am IST if any held review is due for a check, any has been on hold 10+ days, or any review has waited more than 3 days. If none, nothing is sent.
- The sidebar count beside Custom Submissions now counts reviews waiting for a decision plus held reviews whose check is due.

**What did not change:** a held review is still "pending" underneath. It keeps its month slot, its credits rules and its place in reports. Approve, reject, edit, delete and duplicate checks work as before.

**Database change**

Migration `20270930000000_customer_review_on_hold_and_notices.sql`: four hold columns and a consistency rule on `customer_review_custom_submissions`, five notification types, the guard and history triggers re-created, three new functions (hold, release, daily reminder). No row is changed; nothing is on hold when it applies. Rehearsed in a rolled-back transaction, then backed up and applied on 8 Dec 2026.

New cron route `/api/customer-reviews/reminders` (09:30 IST, uses the existing `CRON_SECRET`).

**Not done**

The other ideas in the plan doc (month-by-month report of applied, approved and credited; use-now or save-for-later credits; senior motivation; game-like reminders) are separate pieces.
