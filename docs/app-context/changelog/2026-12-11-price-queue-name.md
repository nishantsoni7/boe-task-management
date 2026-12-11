# 2026-12-11 — Quotations: the quotation's name in the price-approval queue

Owner: "show the name in the price review queue too", after quotations got an internal name (#1245) and the lead began showing it (#1247) the same day. This change has a migration: `20271011000000_quotation_price_queue_name.sql`. It is read-only (one function restated), so it needs no new backup. APPLIED to production 11 Dec 2026 about 12:56 IST, after a dry run that listed only this file.

- The pricing desk's **Waiting for price approval** card shows the name after the number ("QT-NS-01044 · Teak, no fabric"), as the list does.
- No name shows the number alone.
- Code: `quotation_price_queue` in the migration; `quote_name` on `QueueRow` in `api.ts`; `PriceQueue` in `PricingDesk.tsx`. Tests: PGlite suite (2 checks), the new `priceQueue.dom.test.tsx`, the migration ledger in `participantAndOrderTotalSecurity.test.ts`.
- Rollback: re-create `quotation_price_queue` from `20270617000000`, then revert the code.
