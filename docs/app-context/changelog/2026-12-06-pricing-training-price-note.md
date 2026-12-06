# 2026-12-06 — Pricing Training: one note on how a case's price was arrived at

Each row of a taught case already has its own "How you worked this out" field. The case itself had nowhere to say how the WHOLE price was approached — which recipe it started from, why a different wood was used, why the margin moved.

A new "How you priced this overall" box next to "Anything else" holds that, for whoever teaches or checks a similar product later. It is a note read by a person, same as the field beside it — it does not change what the price model learns by itself; the model already learns from every submitted case's own rows and numbers.

Migration `20270916000000_pricing_training_price_note.sql`, rehearsed in a rolled-back transaction against the live database, not yet applied.
