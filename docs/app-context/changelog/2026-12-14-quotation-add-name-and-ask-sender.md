# 2026-12-14 — Quotations: "Add name" on the page, and the asker no longer sees "Send back"

Owner, from screenshots of QT-D-01037: Ask a senior said "name this quotation first (the ⋯ menu, Rename)" and "there is no option to update Quotation name on this page"; then, after sending it to Nitish, the page told the owner "Nishant Soni sent this to you" and offered "Send back to Nishant Soni".

No SQL. No data changes.

- **Add name.** A quotation with no name shows an "Add name" pill beside its number in the header, for whoever may edit; it opens the Rename box (the ⋯ menu's Rename… stays). `QuotationsLayout`'s `title` is now a ReactNode.
- **Name it now.** When Ask a senior is refused for a missing name, the error carries a "Name it now" button that closes the pop-over and opens Rename.
- **The asker is not the senior.** `quotation_ask_state.may_answer` is true for an administrator on any request, their own included. `AskCard.tsx` (`answers`) now treats the person who asked as the asker: "Sent to Nitish Bansal · waiting" and Withdraw. Another administrator who was not asked keeps Send back. The signed-in id goes `BuilderScreen` → `TopPanel` → `AskNote` / `AskButton` as `me`.
- Tests: two new in `requestsAndCards.dom.test.tsx`. Dossier 29 (Rename, Traps).
