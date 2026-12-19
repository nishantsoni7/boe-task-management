# Fabric Library: previous and next in the shade pop-up (19 Dec 2026)

- **What.** Owner, after the shade pop-up went live (#1311): "add previous and next arrows in the pop-up".
- **Arrows.** Round arrows on the left and right of the photo move to the previous or next shade without closing the pop-up. The left and right keys do the same. The order is the order of the grid, so a search or "Own rate only" narrows what the arrows step through. At the first and last shade the arrow is greyed out. The line under the title says where you are ("3 of 15").
- **Not changed.** The details shown, Edit, the tick circle, the data, the rights. No SQL.
- **Tests.** None added: layout only. Not seen in a browser before the pull request; the owner tries it after the merge.
- **Rollback.** Revert the pull request.
- **Dossier.** `modules/17-inventory.md` section 14.
