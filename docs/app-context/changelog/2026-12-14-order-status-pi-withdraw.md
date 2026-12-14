# 2026-12-14 — Orders: ERP status stays Aligned, one PI V2 notice, Withdraw, and the client PDF in the quotation's format

Owner, on Order 551: a revised PI sent to Operations must not change the ERP status or production; remove "Production on hold" and "Production was aligned before PI V2"; keep one "PI V2 awaiting operations review" with what was asked, when and by whom. Then: "Withdraw request" and "Withdraw and send to sales" buttons, and the client's PDF "exactly the quotation which we have shared to the client", the old PDF removed.

This change has a migration: `20271017000000_order_submission_pi_withdraw.sql`. It changes rules (three guards and one decision restated, one new function) **and data** (open advance holds on Orders already aligned are retired), so take a backup before applying it. NOT YET APPLIED. A live dry run (14 Dec, undone) applied it cleanly, retired the one stuck hold (Order 0551) and withdrew PI V3 on Order 0546 correctly.

- ERP status: Aligned once Operations accepts; a revised PI, a question from Operations or an advance below 40% no longer takes it away. Only withdrawing an acceptance does.
- Production: "Not started" until the first acceptance, then Running, changed by hand only.
- The PI V2 notice: shared by whom and when, changed by whom and when, the reason, and Product / What changed / Was (PI V1) / Change to (PI V2), with the change count and the Order value.
- Withdraw request: PI V1 is in force again exactly as it was, Operations' request and notifications go, PI V2 waits for a decision again. Withdraw and send to sales: the same, and PI V2 goes back to the salesperson with the comment. Recorded in the Order's activity. Refused once Operations has accepted.
- PDF: the quotation's pages, from the PI version's own figures. While V2 waits, PDF offers "PI V2 · pending approval from Operations" or "PI V1 · accepted"; the PDF never says so. The old PDF route is gone.
- Code: `piRevisionWithdraw.ts`, `PiRevisionChanges.tsx`, `piClientDocument.ts`, `client-pdf/[versionId]/page.tsx` (new); `operationsHandoff.ts`, `orderWorkspace.ts`, `advanceReadiness.ts`, `AdvanceGatePanel.tsx`, `OrderWorkspace.tsx`, `OrderRevisionModals.tsx`, `OrderStatusWorkspace.tsx`, `QuotationDocument.tsx`, `orderHistory.ts`, `page.tsx`. Dossier 01, last section.
