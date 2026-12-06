# 2026-12-06 — Pricing Training: cane by square foot, wood finish and metal finish as their own options, and the kind of product

Until now a row of a taught case could only be a "Material", so cane was typed six different ways across the first 21 cases ("Back weaving", "Cane", "Back panel"...), finish three ways, and no case said whether it was a chair, a table or a sofa.

**What is new**

- The row's Kind list now offers **Cane weaving**, **Wood finish** and **Metal finish**.
- **Cane weaving** is priced the way it is made: type the panel's width and height in inches (or its square feet if already known), an optional wastage %, and the rate per sq ft. Example: 18 × 12 in = 1.5 sq ft × ₹350 = ₹525. The rate comes from Pricing → Rates (Cane weaving) and keeps following it, so when that rate changes the case is offered for re-pricing like any other row that follows Rates.
- **Metal finish** has its own entry in Pricing → Rates, with no rate yet: enter it there. **Wood finish** uses the Polish entries already in Rates.
- Each case has a **Kind of product** (Chair, Dining table, Sofa...). Until someone chooses, the box shows what the name suggests.
- **Check the old cases** on the Training list: each old case with the kind its name suggests and the rows that look like cane or a finish. Confirm or correct, one case at a time. Confirming only names things: no price changes and the case stays submitted.

**Also fixed:** the "Number of seats" way of working out a row, added earlier the same day, could not be saved (the database still refused it). No case had used it yet. It saves now.

Migration `20270917000000_pricing_training_named_parts.sql`: one new nullable column, one check widened, one Rates entry with no rate, the save function re-created, two new functions. No existing row or price is changed. Rehearsed in a rolled-back transaction against the live database (state identical before and after), not yet applied.

This is piece 1 of three. Piece 2 (Training learns what to ask) and piece 3 (same and related products, merge on confirmation) are not built.
