# 2026-12-22 — Quotations: sending a quotation to sales returns to the Requests page

Owner feedback, 22 Dec 2026. Branch `quotation-send-returns-to-requests`. No SQL.

- `BuilderScreen.tsx`: after "Send and complete the request" succeeds on a quotation made from a request, the builder opens `/quotations/requests`. Save, and the Ask a senior reply, still stay on the quotation.

Checks: builder tests (builderPolish, builderRedesign, topRow) pass.
