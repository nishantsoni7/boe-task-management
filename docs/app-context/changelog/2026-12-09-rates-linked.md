# 2026-12-09 — Your rates in Pricing → Rates, and the taught products linked to them

Step 3 of making a rate change reach every taught product. Until now only 4 of the 143 rows of your 21 taught products followed a rate, so changing a rate reached almost nothing.

**Your rates, as you gave them**

- Polish for a chair with arms: **600** (was 700).
- Metal finish: dining chair **300** powder coat, **700** electroplating; lounge chair **500** powder coat, **1,200** electroplating. (The old single "Metal finish 250" becomes the dining chair powder coat rate.)
- Booth sofa structure, per seat of **22 inches**: **2,000** (wood in the base only), **2,400** (base only, heavy base), **2,400** (base and back), **2,800** (base and back, heavy base).
- Seat upholstery for a chair without arms **350**; upholstered seat pad **500** and back pad **600** for a chair with arms.
- Table top: laminate **280** and wooden **310** per sq ft; wood finish on a table top **100** per sq ft.
- Miscellaneous: **200** for chairs (as before), **300** for tables.

**The taught products**

- **48 rows are now linked to their rate**: finish, wooden structure, upholstery, cushions and pads, cane and woven backs, miscellaneous, and the two tables' tops and finish.
- **No taught price changes on the day.** A row priced by area (a table top, a woven back) now carries its area, so it still comes to the same amount.
- **Pricing → Re-price** now lists each product whose linked rows differ from today's rates (for example armchairs taught with polish at 450 to 550). Press **Re-price** or **Keep as taught** on each, as before.
- A quotation's taught price for these products follows today's rates straight away.
- **36 rows stay typed**: the booth sofas (until you pick the tier for #10), one-off stools, metal frames, small caps, metal finish on tables, and 14 single figures no rate holds yet.

**Technical**

- One data migration, `20271004000000_pricing_rates_link_taught_rows.sql`. No table, column or function changes. **Applied to production on 9 Dec 2026 at 09:39 IST**, after a fresh verified backup, and checked there: 48 rows linked, the 14 rates and your two changes in, no amount moved.
- Rehearsed on the live database inside a rolled-back transaction: every self-check passed (48 rows linked, no amount moved, 14 rates added).
- Test: `src/lib/pricing/ratesLinkStep3.test.ts`. Not seen signed in.
