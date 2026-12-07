# 2026-12-07 — Pricing Rates: your overhead and margin now reach all 21 taught products

When you changed your overhead or margin percentage, the app checked **2 of your 21 taught products** and said nothing about the other 19. Those 19 kept their old percentages, and the estimator kept learning their old prices.

**Why it happened**

A row of a taught product only followed a Rates entry if somebody picked that entry from a dropdown while teaching it. Counting the live data on 7 December: of 143 rows across your 21 products, **4** had been linked — and all four are the overhead and margin of two products. Nobody did anything wrong; it is simply a box that is easy to leave alone.

**What changed**

An Overhead row *is* your overhead and a Margin row *is* your margin — the row already says which it is, so there is nothing to pick and nothing to tag. The app now treats such a row as following your percentage by itself.

So the next time you change a percentage in Pricing → Rates, every product that would move is listed, with the old and new figure side by side — "Margin 20% → 25%" — and you press **Re-price** or **Keep as taught** for each. Same two buttons as before, just on a complete list instead of a list of two.

**What it does not do**

It does not change a single price by itself, and it does not touch what a salesperson sees. A quotation's taught price keeps showing exactly the figure the product was taught with until you re-price that product yourself. That matters because one of your products is taught with a **35% margin**, not 20% — presumably on purpose. You will see it listed as different from today's 20%, and pressing **Keep as taught** silences it until you change your margin again.

A product you already linked by hand carries on exactly as before, and a row that is a quantity × rate is never guessed at — nothing on such a row says which rate it is, so it still has to be picked.

**Database change**

Migration `20270926000000_pricing_training_followers_percents.sql` re-creates `pricing_training_followers()` so the list can see those products at all. Everything else about it is unchanged: the same people may read it, only submitted products are listed, the same details come back, in the same order.

One function body. No table, column, row, policy or grant changes, so no backup is needed. It was rehearsed against the live database inside a transaction that was rolled back — with a deliberately wrong figure first, to prove the checks really run — which measured the change exactly: **2 products listed before, 21 after**. It was then **applied on 7 Dec 2026 at 23:38 IST**, and reading it back confirmed the same: the list now sees all 21 of your taught products.

To undo it, re-run the function block from `20270830000100`.

This is step 1 of piece 2 of the 7 December price-engine review. Step 2 (Rates holding the figures you actually price with — 53 rows use a rate that was never saved) and step 3 (confirming which rate each row is) are not built.
