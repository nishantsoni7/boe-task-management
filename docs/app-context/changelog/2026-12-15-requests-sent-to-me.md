# 2026-12-15 — Quotations › Requests: "Sent to me | Everyone"

Owner, from a screenshot of Requests: "by default i should see only quotation requests sent to me only. With an option to see requests sent to Nitish also".

No SQL. No data changes.

- **Sent to me first.** A senior (Admin, or Quotations view_all + edit, as `quotation_is_desk`) opens Requests on "Sent to me": only the requests sent to them, in Waiting and Completed. "Everyone" shows the rest (for the owner, the ones sent to Nitish). It starts on Sent to me each time; the tab counts and the header line follow the choice.
- **Salespeople unchanged.** No switch; they keep the requests they sent.
- Helpers `isRequestDesk` and `sentToMe` in `src/lib/quotations/requestTabs.ts`; 3 new tests in `requestTabs.test.ts`. Dossier 29 §59 and the table row; §58's stale "NOT YET APPLIED" corrected.
