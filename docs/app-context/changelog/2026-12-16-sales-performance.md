# 2026-12-16 — Orders: Sales performance (piece 1)

Owner, as head of sales: total sales by period as a pie, and each salesperson month by month, so he knows what to discuss with each of them. Mockup v2 approved with the build plan.

Migration `20271033000000_sales_performance.sql` adds one permission action and one read-only function. No table, column or existing row changed. APPLIED 16 Dec 2026 about 23:29 IST, after a verified backup at 23:27 IST, before the merge.

- **New page** Orders › **Sales performance**, right under Dashboard. Admins see it; anyone else needs the new permission **View sales performance** (off by default, given per person).
- **Periods.** This month, Last month, Month before, Last 3, 6 and 12 months, and the Financial year from 1 April, each with the change against the span before. The chosen period drives the bar chart's highlight and the pie.
- **Pace line.** Where the month will end at today's pace, against the month's target, plus the advance still to collect.
- **Charts.** Sales per month for 12 months against target; share of the period's sales by salesperson.
- **Team scorecard** for the month so far: sales, % of target for the days gone, orders, average order, last order, advance due and one note (Behind pace, Falling 3 months, No order in N days, Advance due, PIs returned, Small orders, Ahead of target, On track). Open a row for up to three talking points and the person's PIs waiting, returned and lost.
- **Month by month**, 6 or 12 months, each cell shaded by how much of that month's target was reached, with a total and a trend.
- **A sale** is counted exactly as the Dashboard's Revenue card counts it (product value after discount, excl. GST, on the confirmation date, without cancelled or test orders). Old Orders from ClickUp are not counted yet (piece 2).
- **Targets** come from Scoreboard (Team Today). None were set on 16 Dec 2026, so the page shows "No target set" until they are.
- **Proof.** 21 unit tests, 31 database checks on an in-memory copy of the migration (including the same totals as the Dispatch plan's sales read), and a rolled-back run on the live database: 25 orders from 8 people read in 3.7 KB, nothing kept. See dossier 01, last section.
