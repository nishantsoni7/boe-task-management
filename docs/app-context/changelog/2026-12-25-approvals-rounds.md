# 25 Dec 2026: Approvals, every round between Sales and the client

- Confirmed Order, Products, Approvals: one table with a column for fabric, wood finish, metal finish, marble and rope / wicker. The counts on top are also the filter. "Waiting for you" lists what Sales must answer, in the client's own words.
- Every round of a choice in one panel: what was shown, what the client said (with their photo), what Operations answered. "The client told me by phone" records a request too.
- When another choice is sent, Sales says whether the price or the delivery changes, and the client reads it before approving.
- The client's link: new, with Best of Exports, and approved in separate lists; their own words beside the next choice; Ask a question; edit or take back a request; ask for a change after signing (what is signed stays until Sales, and Operations after the final list, agree).
- For you: also questions, requests after signing and clients who are late to answer. Menu "Finishes to check" is now "Approvals to check".
- Migration `20271070000000_order_finish_rounds.sql`: nullable columns on `order_finish_items` and `order_finish_events`, one trigger, one new helper and seven re-created functions with the same signatures and grants. No existing row changes. NOT APPLIED when this was written; it must be applied before the code goes live.
- Dossier 01, "The client's fabric and finish approvals".
