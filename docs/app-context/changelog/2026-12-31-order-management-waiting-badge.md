## 2026-12-31: PIs waiting for approval show on the Order Management tile (branch `fix/order-management-waiting-badge`; no SQL)

- **What went wrong:** PID-00042 was waiting for the owner and the Order Management tile showed nothing. The tile counted unread notices only; "PI submitted" notices are hidden from that inbox, and opening a notice clears it.
- **Now:** for everyone who can approve PIs the tile says "1 waiting", "2 waiting" and so on, until each PI is approved, rejected or sent back. Reading a notice, Clear all and the For you settings do not remove it. With none waiting, it shows unread notices as before.
- One number for both: the tile and the "PI waiting for approval" card share one read, so they cannot disagree and no request is added.
- **Not counted:** revised PIs on running orders, change requests and documents.
- **Rollback:** revert the commit.
