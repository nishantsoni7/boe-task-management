# 2026-12-16 — Order page: "Already in the bank"

Owner, after trying "Already in the bank" on a PI (PR #1271): "add it to the Order page payment form too". The Order page's Add payment is Finance's own split form (Finance allocators only), so the search gets its own button there, for the same people as on the PI.

Migration `20271025000000_order_find_bank_money.sql` (APPLIED 16 Dec 2026 08:50 IST, before the merge).

- **Already in the bank on an Order.** A new button beside Add payment in the Order's Payment section opens the same search (both kinds, last 12 months, up to 20 rows, payer text and UTR). "Put on this Order".
- **Who.** The creator, submitter or assignee of the Order's source PI, and Finance allocators. An Order with no source PI: Finance allocators only. Not under View As, not on a cancelled Order.
- **Rules, as on the PI.** A credit becomes a waiting payment on the Order, with the Order's client, linked to the credit. A Not identified payment goes on the Order; a verified one goes back to Waiting for Finance.
- **Doors.** `find_order_bank_money`, `claim_order_bank_money` (the PI payment door with the Order's source PI). `find_bank_money` and `claim_bank_money` restated on three internal parts the two pages now share (`bank_money_matches`, `bank_money_take_line`, `bank_money_take_payment`), same behaviour. Dossier 02 §6.9c, the table row.
- **Proof.** Rehearsed on the live database inside a rolled-back transaction (PI and Order 0553, both kinds each). Payment IDs P-AA-0123 to P-AA-0126 were used by the trial and are skipped.
