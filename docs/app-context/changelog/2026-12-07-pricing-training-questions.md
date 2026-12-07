# 2026-12-07 — Pricing Training asks what it needs to know (step A: questions by fixed rules)

Until now Training kept whatever was typed and never said what was missing. Of the 21 products taught so far, 17 have no size, 9 name no wood, and 7 price cane as one amount instead of square feet.

**What is new**

- **Questions waiting** on the Training page: every taught product that leaves something unsaid, the most useful question first. Closed until "Answer them" is pressed.
- **What Training wants to know** on a product's own page, once it is saved: that product's questions, and under them what was already answered.
- The questions, by fixed rules (no AI, no cost):
  - *How big is the cane?* when a cane row is one amount. Type width × height in inches, or the square feet.
  - *About how many kg does the metal frame weigh?* when a metal frame is one amount.
  - *What is the size of this product?* when width, depth or height is empty.
  - *Which wood is the structure made of?* when a structure row names no wood.
  - *What does "Other" cover?* / *What is "Back" made of?* when a row's name does not say (Other, Back, Seat, Top, Legs, Base).
  - *Why is this percentage different?* when overhead or margin differs from what most submitted products use (at least three must agree).
- Every question has **Not needed for this product**. An answered or skipped question is never asked again.
- **A question never blocks Save or Submit.**

**What an answer does**

- A size, a wood or what a row is made of only **fills the blank** on the product. The product stays submitted and no price changes.
- A frame weight and a reason are only **remembered**.
- Cane is the one answer that can change a price, and only when asked to. Example: "Back weaving ₹1,200", answered 18 × 14 in. The screen shows *1.75 sq ft × ₹350 from Rates = ₹612.5. This product has ₹1,200*, and what the product's price would become. **Keep ₹1,200** remembers the size and names the row cane. **Change to ₹612.5** turns the row into cane by square feet following Rates, saves the product, submits it again and writes the reason on it.

Migration `20270918000000_pricing_training_answers.sql`: one new table (closed to the browser), one new function, one read re-created with more on it. No existing row or price is changed. Rehearsed in a rolled-back transaction against the live database (state identical before and after), not yet applied.

This is step A of piece 2. Step B (Training learns a checklist per kind of product and proposes new standing questions for the admin to approve) and piece 3 (same and related products, merge on confirmation) are not built. There is no screen yet to change an answer once given.
