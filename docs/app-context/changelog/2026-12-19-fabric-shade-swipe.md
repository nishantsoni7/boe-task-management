# Fabric Library: swipe between shades on a phone (19 Dec 2026)

- **What.** Owner, after the arrows went live (#1314): "add swipe left and right on phone".
- **Swipe.** In the shade pop-up, a sideways swipe on the photo moves to the next shade (swipe left) or the previous one (swipe right), like the arrows. It needs a clear sideways move of more than 50 px, the same rule as the Inventory picture viewer, so scrolling the pop-up up and down does not change the shade. Nothing happens at the first or last shade.
- **Not changed.** The arrows, the keys, the details shown, the data, the rights. No SQL.
- **Tests.** None added: a touch handler on one element. Not tried on a phone before the pull request; the owner tries it after the merge.
- **Rollback.** Revert the pull request.
- **Dossier.** `modules/17-inventory.md` section 14.
