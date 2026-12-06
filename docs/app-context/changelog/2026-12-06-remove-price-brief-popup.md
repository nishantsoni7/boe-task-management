# 2026-12-06 — Quotations: the price-brief pop-up no longer asks

The owner: "when i share the quotation it asks me to submit a brief of how i calculated the price. That is not required, having option to submit pricing at too many places creates confusion. So let's get rid of that."

`BuilderScreen.tsx` no longer opens the brief pop-up after Send-back or after turning the client link on; the `briefing` state and both trigger call-sites are gone. The component, its database functions and any brief already answered are left in place, unused — nothing is deleted, nothing migrated.

No migration.
