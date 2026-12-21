# 2026-12-22 — My Incentive: the offer card is narrower

Owner, 21 Dec 2026, tried on localhost (viewed as Ashok), then locked. Branch `feat/incentive-tweaks-2`. No SQL.

- `incentive.module.css`: `.offerCard` gets `max-width: 760px` (it used to fill the 1200px column). Only `OfferCard.tsx` uses it, so only the card on My Incentive changes; the panel below it keeps the full width.
