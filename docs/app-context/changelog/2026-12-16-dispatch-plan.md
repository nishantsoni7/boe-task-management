# 2026-12-16 — Orders: Dispatch plan, piece 1

Owner: plan each month's dispatch priority with a ₹ target, from Operations' pending sheet, with a buffer that belongs to the next month, and never forget a promised product. Mockup version 4 approved the same day.

Migration `20271027000000_dispatch_plan.sql` (two protected actions, one notification type, three closed tables, five functions; nothing existing touched). Applied to production 16 Dec 2026 11:49 IST, after a verified backup.

- **New page** Orders › Dispatch plan: one month per page (this month and next), Not planned beside it (Decide first, Waiting, Set aside), the buffer at the foot of each month. Drag, Add, Suggest orders, promises, pieces per item, target and buffer, Share, changes since sharing, factory sheet to print, Undo.
- **Upload sheet**: Operations' "Pending project" Excel is read in the browser; only its rows are saved.
- **Who**: `plan_dispatch` plans and shares (admins already); `view_dispatch_plan` sees the shared plan, uploads the sheet and prints. Grant per person in Control Center.
- **Told when shared**: a notice in Orders and a For you item ("Dispatch plan changed", on by default) until they open the plan.
- **Not built yet**: Track and Close month (piece 2), Fair share (piece 3). Dossier 01 "Dispatch plan, piece 1".
