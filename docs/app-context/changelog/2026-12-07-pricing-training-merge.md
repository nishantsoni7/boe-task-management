# 2026-12-07 — Pricing Training: merge a product taught twice, "Not the same", and undo

Part 1 only told you that a product looked like one already taught. Now an admin can settle it.

**What is new**

- **"Taught twice?" on the Training page (admin only).** Every two entries that look like one product are shown side by side: photo, name, number, size, price, who taught it and when. Example: #11 "100-AB002 Chair" at ₹4,000 beside #12 "Dining chair 100-AB002" at ₹4,300.
- **"Keep this one".** Press it under the entry you want to keep. The page asks first ("Keep #11 and hide #12?"), and merges only on "Yes, merge". The other entry is hidden: it leaves the Training list, the price estimator, the quotation picker, the questions and the re-pricing list. Nothing is deleted, nothing is copied, and no price changes.
- **"Not the same".** For two entries that only look alike. The page asks first because this is final: that pair is never offered again, and the yellow "already taught" notice stops naming it.
- **Undo.** The kept product's page says "Merged from #12" with a link. The hidden entry's page is read-only, says where it went, and an admin has "Undo merge" there. It comes back exactly as it was (submitted or draft).
- **Quotations follow.** A quotation line that had picked the hidden entry now shows the kept product and its taught price. The price already typed on the quotation is not touched.

Only an admin merges, undoes or says "Not the same". Everyone else sees the notes but no buttons.

How a pair is found (unchanged from part 1): the same product code of six characters or more, or exactly the same name of two words or more, the same kind, and no size more than an inch apart. Look-alikes that differ (another size, another make) are only listed as related and are never offered for merging.

**Database change: migration `20270922000000_pricing_training_merge.sql`.** A third status `merged` on a Training case with four new columns (merged into, when, by whom, what it was before), a small table for the "Not the same" pairs, four new functions (merge, undo, not the same, and one read), and three existing reads re-created so that hidden entries are left out. No existing row or price is changed. Rehearsed on the live database inside a transaction that was rolled back: merge, undo, a chain of two merges, "Not the same", a non-admin being refused, and the state before and after were identical (21 cases, 143 rows, same totals). Applied to the live database on 7 Dec 2026 at 11:55 IST after a verified backup; the live products, rows, totals and history were unchanged afterwards. (It is numbered 20270922000000 because another change took 20270921000000 the same morning.)

Known limits: a hidden entry can still receive a message; a merge is not offered for look-alikes even if you want one (teach the kept one again instead); the kind of product still goes by the name until "Check the old cases" is done.
