# Dispatch plan: the month's list runs by dispatch date (19 Dec 2026)

- **Owner's ask.** "Need the list to be aligned in order of Dispatch date planned. Earlier the date, the data will be on top."
- **Now.** In each month's list, orders with a Dispatch by date come first, earliest on top; orders with the same date keep their order between them; orders with no date follow, in the order they had. Setting or changing a date moves the order to its place at once ("544: dispatch by 10 Jan, now number 4"); clearing it sends the order below the dated ones.
- **Moving by hand.** A dated order's place comes from its date: its menu no longer offers Move to top / up / down, and dragging it out of date order puts it back. Undated orders still move by drag and the menu, below the dated ones.
- **Sharing.** The new order is a change to the list, so it shows as "changes not shared" until Share; Operations sees the dates at once and the order after Share. The target line and the Excel file follow the list.
- **No SQL.** `dateOrder(P)` in `model.ts`, run by `sync` (load and every move) and `reorder`; the page runs it when a date is set and after Move to top / up / down.
- **Tests.** `model.test.ts`: date order, a drag undone, undated orders still reordered, same date keeps order. 41 dispatch plan tests pass.
- **Rollback.** Revert the PR.
