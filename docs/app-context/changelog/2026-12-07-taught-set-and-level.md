# 2026-12-07 — Quotations: a taught price now says when it is not the price of one piece

A quotation line could take a taught figure and use it as the price of one piece even when it was never that. Three ways a wrong number could reach a customer, all now spoken out loud.

**1. A price taught for a set of pieces**

A nesting-table pair was taught as one figure for both tables. On a quotation line that figure was offered as the price of one table, with a **Use** button that would fill the line with it — roughly twice the real price.

Now the card says **"This is the price of a set of 2, not of one piece."** The figure is still shown, because reading it helps, but **Use** is gone: work out the one-piece price and type it yourself. The same for a figure taught as a factory cost, an MRP or a last negotiable price — it says which, and will not fill a line.

"Why this price" also stops borrowing a costing from such a product, because a set price compares with nothing on the line.

**2. The line's size that was not used**

If a line wrote "48 x 24 x 18" but the taught product has no part priced by area, the size changed nothing and the price shown was for the size it was taught at. Nobody was told. Now the card says so, and names the taught size: *"Priced at the size it was taught (36 × 36 × 24 in), not at this line's: no part of this product is priced by area."* It also says when a size was written in words it cannot read, such as "Standard size".

**3. A part that could not be worked out**

A part priced by area needs a height. Without one it counted as zero — and the percentages below it (overhead, profit) then took their cut of the smaller cost, so the whole price came out quietly lower. Now the card says *"Top and sides could not be worked out, so it adds nothing to this price."* Two or more are named together.

All three notices are shown to **everyone who may quote**, not only to Pricing people. What a price is made of is still Pricing's alone.

**Database change**

Migration `20270925000000_pricing_training_library_set_and_level.sql` re-creates `pricing_training_library()` so each taught product also carries how many pieces its figure covers (`per_set`) and what kind of figure it is (`price_level`). The quotation screen could not see either before, which is why it trusted a set price.

It changes one function body. No table, column, row, policy or grant changes, so no backup is needed. It was rehearsed against the live database inside a transaction that was rolled back, with a deliberately wrong check first to prove the checks really run, and then **applied on 7 Dec 2026 at 17:23 IST**. Reading it back: all 21 taught products now carry both, the only product taught as a set is #2 (a set of 2), and every other one is a selling price — so exactly one product loses its **Use** button today. To undo it, re-run the function block from `20270922000000`.

Nothing else moved: the same people see the same things, the same products are listed, and no saved price changed.
