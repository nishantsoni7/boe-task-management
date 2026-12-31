## 2026-12-31: The price estimator learns from every quotation priced for sales (branch `feat/pricing-learns-answered-quotations`; migration `20271096000000_pricing_learns_answered_quotations.sql`, functions only, APPLIED 2026-12-31 by the owner)

- When a senior answers a salesperson's request, the prices on that quotation count at once, although it is still a draft. Before, 29 such quotations (366 prices) were never learned.
- A quotation nobody answered, or one waiting for an answer, still does not count. Nor does a price filled in by the suggestion itself.
- Who sees the suggestions is unchanged.
