# 2026-12-24 — Orders by pod: a senior sees the pod, a junior sees the orders only

Owner request, 23 Dec 2026, plan approved 24 Dec 2026. Branch `feat/orders-pod-visibility`. SQL: `20271056000000_orders_by_pod.sql` (functions, policies and two triggers; no table, column or row changes). APPLIED 24 Dec 2026, 11:55 am IST, before the merge, after a rolled-back trial on the live database.

- The pod list is the one in My Role & Pay, Team and pods. An order follows its current salesperson. No pod saved = nothing changes.
- **Senior**: reads their juniors' orders, PI drafts, files, payments and pending approvals. View only; commission and payment screenshots stay hidden. Dashboard tabs Mine / each junior / Whole pod; a person filter on PI Drafts and Payment Requests; Confirmed Orders keeps its sales person filter.
- **Junior**: a new My pod page with the other orders of the pod: number, client, salesperson, dates, status, products, pictures, sizes, quantities, pieces dispatched. No price, payment, approval, PI or file, on the screen or from the database.
- **Readers of every order**: a pod choice in the Confirmed Orders sales person filter.
- Nothing is visible across pods.

Checks: `supabase/tests/orders_by_pod_pglite.mjs` (83 checks: two pods, every kind of reader, under row security).
