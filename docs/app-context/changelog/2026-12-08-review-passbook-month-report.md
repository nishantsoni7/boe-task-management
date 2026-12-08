# 2026-12-08 — Review Workflow: review passbook and month report

Each review carries four dates (posted on Google, sent, approved, paid in salary) and no screen showed them together. This adds one place for the owner and one for each employee.

**What changed**

- **Reports → Month report** (bottom of the Reports page, reviewers only). Pick how a review is put in a month: **sent in the month**, **approved in the month**, or **paid in that month's salary**. The table shows one row per person: reviews, waiting, on hold, approved, rejected, credits earned, paid in salary, in wallet, taken back, and a total. Tap a name to see that person's reviews, each with all its dates and where its credits went, e.g. "Posted 28 Nov · Sent 30 Nov · Approved 3 Dec · 1.5 credits · November 2026 salary".
- **My Reviews → My review passbook** (everyone). The same lines for your own reviews, newest first. If a credit was taken back after it was paid and is still owed, a note says it comes out of the next credits, never the salary.

**How "which salary" is worked out**

The app stores salary use as one amount per person per payroll month, not per review. The passbook therefore spends the oldest credits first. A take-back takes that review's own credit; if it was already paid, other credits in the wallet cover it, and anything left is paid from the next credit. On today's data this matches every balance exactly (everyone has spent everything at each payroll).

**Database change**

Migration `20271001000000_customer_review_passbook.sql`: one read-only function, `customer_review_passbook`. Reviewers see everyone, others only themselves. Credits only, no rupees. No table, row or rule changed, so no backup was needed. Rehearsed on the live database in a discarded transaction (reviewer: 26 reviews and 35 credit rows; an employee: only their own 19; asking for somebody else refused), then applied on 8 Dec 2026.

**Not done**

Counting credits by approval date with a salary cut-off is the next part of the plan and needs the owner's decision first.
