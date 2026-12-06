# 2026-12-06 — Pricing → Rates: raise several at once

The owner's third ask (after the Training-list photo and the extra-photos gallery): tell the system "wood went up 4%" and have it update the backend prices at once, with new quotation suggestions picking it up while old prices stay as taught.

Most of the machinery already existed — rate history, "Follow a rate" on a chair's rows and overhead/margin %, and the rule that a rate change only reaches new quotation suggestions, never an already-taught case. The missing piece was raising several rates together instead of typing each by hand.

Added a "Raise several at once" card, covering every rate on the page — woods, metals, and the named part rates (cane, cushion, polish, fittings, overhead %, margin %, and any custom rate): tick the rates that moved together, type one percentage, see each old → new, then Save. Nothing is written until Save.

No migration: it calls the existing rate-save functions, once per picked rate.
