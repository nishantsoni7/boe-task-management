# 2026-12-15 — Add payment: "Already in the bank"

Owner, from the Add payment form on PID-00036 (Isprout): "I should have an option to map with existing non linked bank payments … the payment had came long ago in Oct but it must be in suspense, so i should get an option to search and find the right payment and register it. … for all the sales candidate and Nitish also."

Migration `20271021000000_add_payment_find_bank_money.sql` (APPLIED 15 Dec 2026 15:31 IST, before the merge).

- **Already in the bank.** Add payment on a PI has a "New payment | Already in the bank" switch. The search starts on the client's name and finds, from the last 12 months, HDFC credits nobody recorded and Not identified payments nobody has used. Each row: date, amount, the bank's payer text, account, UTR, and what it is. Pick one, press "Put on this PI".
- **Nothing counts until Finance confirms.** A credit becomes a payment on the PI, linked to the credit, Waiting for Finance. A Not identified payment goes on the PI; if Finance had verified it, it goes back to Waiting for Finance. Verifiers see it in For you › Payment requests to verify.
- **Who.** The same people as Add payment on that PI (its creator, submitter or assignee, and Finance allocators). No new permission.
- **Doors.** `find_bank_money`, `claim_bank_money`; `finance_payment_requests_guard_approved` and `_guard_decision_status` each gain one line letting that one change through inside the claim. Dossier 02 §6.9b and §9, the table row.
- **Proof.** Rehearsed on the live database inside a rolled-back transaction; 19 new tests; related tests run. Payment IDs P-AA-0117 to P-AA-0120 were used by the trial runs and are skipped.
