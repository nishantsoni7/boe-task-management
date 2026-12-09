# 2026-12-09 — When the client backs out, deleting the PI reopens the quotation

Fourth and last release of "a lead marked Converted makes its PI draft". Until now, deleting a PI left its quotation Confirmed and locked, and only an administrator could reopen it. The salesperson was stuck.

**What changes**

- **Deleting a PI made from a quotation reopens that quotation** (back to Negotiating), so it can be changed and made into a PI again later. Its history records it: "PI draft PID-00318 was deleted, so the quotation is open again".
- **The delete dialog says so before you delete:** "Made from quotation QT-NS-01018. Deleting it opens QT-NS-01018 again, so it can be changed and made into a PI later."
- **Then it asks where the lead goes**, when the lead is still Converted: **"Where does the lead go now?"**
  - **Back to Negotiation** (picked first): the client is still talking. The lead's next step becomes "Talk to the client again".
  - **Dead**, with a reason: the client is not going ahead. The quotation is marked Lost with the same reason.
  - **Decide later** leaves the lead in Converted.
- When there is no lead to ask about, the success line adds "QT-NS-01018 is open again."

**Rules**

- Any PI that can be deleted reopens its quotation: an unsent draft, one returned for changes, one submitted, or one rejected.
- Only a Confirmed quotation is reopened. A quotation in any other state only loses its link to the PI, as before.
- The reopening can never stop a deletion: if it fails, the PI is still deleted and the quotation stays Confirmed, as before.
- Somebody without Sales access sees the dialog line and the success line, but is not asked about the lead.

**Technical**

- One database trigger, `order_submissions_reopen_quotation` (migration `20271003000000_quotation_reopens_when_pi_deleted.sql`). No table, column or data changes. **Applied to production on 9 Dec 2026 at 06:14 IST**, before the merge, and verified there: the trigger is on, and clients cannot call its function.
- Rehearsed on in-memory Postgres with the real migration: `supabase/tests/quotations_pglite.mjs` (178 checks pass).
- Tests: `src/lib/quotations/backOut.test.tsx`; the success-line checks in `submissionDeletion.test.ts` and `piDeleteModal.render.test.tsx` follow the new words.
- Not seen signed in.
