## 2026-12-31: New product photos are read by themselves, on a small budget (branch `feat/pricing-reads-photos-automatically`; migration `20271100000000_pricing_photo_auto_read.sql`, APPLIED 2026-12-31, but it never ran until `20271101000000`)

- Every 10 minutes BOE One reads the product photos nobody has read, so arms, back, seat and base count in the price estimator. Photos behind prices it learns from go first.
- A basic, cheap reader: about 3 paise a photo. Spending stops at ₹100 a day and ₹3,000 a month, the button on Price learning included.
- The same picture is never paid for twice: its facts are copied.
- Price learning shows the rupees spent today and this month, a pause and its reason, and the photos that could not be read after three tries.
