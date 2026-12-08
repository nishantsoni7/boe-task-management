# 2026-12-08 — Pricing Rates: what your taught products price that your Rates list does not hold

Pricing → Rates now has a card at the bottom: **"Priced in your taught products, but not in your Rates"**. It shows the prices your taught products actually work to on rows that follow no entry in the list above — the reason a rate rise still reaches almost nothing.

**Why it was needed**

Step 1 (7 December) made a change to your overhead or margin reach all 21 taught products. It could not do the same for the rest, and counting the live data on 8 December shows why: of the 143 rows in your 21 submitted products, **84** are a quantity × rate that follows no entry at all. Those 84 rows use **64 different name-and-price pairs**. There was nowhere in the app to see them, so there was no way to know what your Rates list was missing.

**What the card shows**

The 64 split three ways, and only two are worth your attention:

- **Add these — 14.** Each is priced the same everywhere it is used, so one rate can hold it: Hardware ₹100, Seat base ₹200, Others ₹200, Big table top ₹225, Back cushion ₹350, Back panel ₹350, Edge banding ₹400, Legs ₹500, Frame ₹1,300, Frame and legs ₹1,300, MS Base ₹2,100, Weaving ₹3,000, Back upholstery ₹3,600, Base ₹4,400. Each has an **Add as a rate** button.
- **These need your decision — 48, under 12 names.** One name priced several ways, so no single rate can hold it. **Finish** is priced **8 different ways**, from ₹250 to ₹2,000. Wooden structure five ways, ₹1,900 to ₹9,750. Seat upholstery four ways, ₹350 to ₹2,700. Also Back, Seat, Seat cushion, Back weaving, Metal finish, Wood finish, Top, Metal frame and Other. The card shows each name with its range and how many products use it, as a question rather than a button.
- **Already a rate — 6.** Left out of the card entirely. Cane Weaving ₹350, Seat cushion ₹350, Seat upholstery ₹650, Miscellaneous ₹200 and Metal Finish ₹250 *are* entries you already have, typed in by hand instead of picked. Nothing to add; linking those rows is step 3.

The split is not arbitrary — the app already behaves this way. A row named as cane, cushion or metal finish is linked to its rate automatically, because each of those has exactly one entry. Wood finish and upholstery are deliberately **not**, because you already keep two polish rates (₹450 chair, ₹700 armchair) and the app cannot guess which one a row means. The gap in the code is the same gap in the data.

**What it does not do**

It changes no price, saves nothing by itself, and does not link any row to any rate. **Add as a rate** only fills the "Add a rate" boxes already on that page — name, price and unit — and scrolls to them, so you check the unit and press the existing **Add**. There is still one way to save a rate, the same one as before.

Making your Rates list complete does not by itself make a rate rise reach a taught product: those 84 rows still follow nothing. That is step 3, and it only becomes reliable once the 12 names above are settled and "Check the old cases" has been run (all 143 rows are still unnamed).

**How it is built**

One pure function, `notInRates` in `src/lib/pricing/training/reprice.ts`, and one card in `PartRates.tsx`. **No database change and no new read**: step 1's migration already made the followers read return every submitted product with its rows, so the card is arithmetic on what the page had already fetched.

Only a quantity × rate row following no entry is counted. A row that follows one is already linked; a row with a single typed amount has no rate to follow (the follow logic needs a quantity); an overhead or margin row is your own percentage. A figure whose money *and* name match a saved rate is left out, so nothing is offered twice.

Tests: five in `reprice.test.ts` for the arithmetic, four in `PartRates.dom.test.tsx` with the screen actually mounted — the Add button fills the boxes and writes nothing, a person who may only look is offered no Add, and the card disappears when every row already follows a rate.

This is step 2 of piece 2 of the 7 December price-engine review. Step 3 (confirming which rate each row is, suggested from the row's name, never its figure) is not built.
