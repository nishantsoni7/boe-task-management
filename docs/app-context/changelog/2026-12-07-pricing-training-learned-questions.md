# 2026-12-07 — Pricing Training: it proposes questions from your products, you approve

Until now Training asked only the fixed questions and the ones you wrote yourself. It did not look at what your products have in common.

**What is new**

- **Training proposes, you decide.** On Pricing → Training → Questions there is a new block, "Learned from your products". Training counts the submitted products of one kind and proposes a question when most of them agree. Example: 12 of your 15 chairs have a wood finish row, so it proposes "Ask where Wood finish is when a chair has no row for it", and shows "12 of 15 submitted chair products have one". You press **Approve** or **No**. Nothing is asked before you approve. A decided proposal stays in the list with an "Ask this" switch, so a No can become a yes later.
- Two kinds of proposal: a part that most products of a kind have (asked when a product of that kind has none; "It has none" is one press), and a part that usually names its material (asked when a row leaves it blank; the answer fills the blank).
- It needs at least 4 submitted products of one kind, and 2 in 3 of them agreeing. It learns only from products whose kind somebody chose and rows somebody named, so do "Check the old cases" on the Training page once: today no product has a chosen kind, so nothing is proposed yet.
- **A new standing question, "Is this amount right?"**, with its own switch: asked when a row is 3 times above or below what the same row usually costs on that kind of product (it needs 5 such rows first). Example: polish is about ₹500 on most chairs and ₹2,000 on this one. The reason you type is remembered; no price changes.
- **Two more named parts: Upholstery and Seat cushion**, beside Cane weaving, Wood finish and Metal finish. A row called "Seat cushion", "Foam", "Fabric" or "Upholstery" is now offered for confirming in "Check the old cases", and "Start from Rates" names its cushion row.

No answer to these questions changes a price.

Migration `20270920000000_pricing_training_learned_questions.sql`: widens the list of parts a row may carry, adds two empty columns and one row (the new standing question) to the question list, and re-creates two functions. No existing row or price is changed. Rehearsed in a rolled-back transaction against the live database (state identical before and after), not yet applied.

Not built: piece 3 (same and related products). A proposal is never withdrawn by itself when the products change; switch it off.
