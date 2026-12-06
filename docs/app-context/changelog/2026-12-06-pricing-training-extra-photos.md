# 2026-12-06 — Pricing Training: a case can keep extra photos

The owner asked for an option to add extra photos to a taught product: a different angle, a better-quality shot, or a later version.

A case's main photo keeps working exactly as before (it's still what the Training list, the taught-price picker on a quotation and Price logic's columns show). Underneath it on the case page there's now a small gallery: "Add another photo" uploads one more, each with an optional one-line caption; "Make cover" swaps the gallery photo with the current main one (the old main photo isn't lost — it joins the gallery); Remove deletes one. Up to 6 extra photos per case.

Database: one new column, `pricing_training_cases.photos` (a jsonb list of `{path, caption}`), saved and read the same way `moq` and the pricing-sheet scan already are. No new table, bucket or storage policy — an extra photo uploads into the same `pricing-training` bucket the main photo already uses.

Migration `20270915000000_pricing_training_photos.sql` has been rehearsed in a rolled-back transaction against the live database (round-trips correctly, zero residue) and dry-run pushes cleanly, but has not been applied; the PR has not been merged.
