# 2026-12-06 — Quotations: Edit a taught price from the product line

Owner, with a screenshot of QT-S-01034 (Metal Chair Option - 1, taught price ₹7,560): "There should be an option to edit the already fed pricing in case I think some things need to be changed."

The Taught price box on a product line now has an **Edit** link beside "This one is different", "Change" and "Remove". It opens the picked case itself in the same side panel as Teach my price: every element, Overhead % and Margin %. **Save changes** saves the case and resubmits it in one go, so it never sits waiting to be resubmitted, and the box shows the new taught price at once.

- The link is for the people who see Teach my price (Pricing with Create, or Admin), on a quotation that can be edited.
- The change is to the case, so every quotation that picked it shows the new taught price in its box.
- No price on any quotation changes by itself (owner's rule of 16 Nov 2026: a taught price never fills itself). After an edit the box offers **Use**.
- Save changes stays off until something in the case is changed.
- "Change" still picks a different taught product; it now says so when hovered.

Before this, a taught case could be changed only in Pricing → Training (open the case, save, resubmit).

No migration: `pricing_training_save` already lets anyone with Create change any case.

Rollback: revert this pull request. Nothing in the database changes.
