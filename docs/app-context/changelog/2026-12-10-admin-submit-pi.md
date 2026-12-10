# 2026-12-10 — Orders: an admin can submit any salesperson's PI

Owner request, 10 Dec 2026. No SQL.

- On a PI draft or a PI returned to Sales, an active admin now sees the same Submit for approval steps the salesperson sees. The database (`can_edit_order_submission`) already allowed this; only the screen hid it (`describeSubmissionActions` gets `canEditSubmission`).
- The PI stays the salesperson's: `submitted_by` and `created_by` do not change. If no salesperson was chosen, Submit fills in the PI's owner, not the admin.
- "Submitted by" on the PI page shows whoever pressed Submit last, read from the PI's history (`lastSubmitterId` in `submissionActivity.ts`).
- An admin's submit also stamps the PI approval when the admin holds approve_order (existing auto-approval rule).
- Not given to an admin: Change PI (file storage is owner-only) and asking for an advance exception below 40% (the database refuses; the page shows "Only the person who owns this PI can request an advance exception.").
- Tests: `submissionWorkflow.test.ts`, `submissionActivity.test.ts`; pins updated in `draftsAccess.test.ts` and `piApprovalModals.render.test.tsx`.
