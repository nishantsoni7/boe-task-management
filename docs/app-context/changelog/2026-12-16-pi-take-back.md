# 2026-12-16 — Take back a returned PI

Owner, on a PI he returned to Sales that Sales did not answer: a button that takes it back so he can send it on to Operations himself.

Migration `20271030000000_pi_take_back_from_sales.sql` (replaces one function, no table or data change; APPLIED 16 Dec 2026 18:14 IST, before the merge).

- **Take back.** On a PI in "Returned to Sales", whoever holds `orders.approve_advance_exception` sees **Take back** where Sales sees "Submit with a reason". It opens the usual Submit dialog (one of the three reasons). The PI goes to Submitted in his name, the advance exception is approved by him in the same step, and the salesperson gets "Approval to proceed below 40% was granted". Then **Approve PI & Create Order** sends it to Operations as usual.
- **Everyone else unchanged.** Only the PI owner may ask for an exception anywhere else; the database still refuses with `ADVANCE_NOT_OWNER`.
- **Trail.** "Taken back from Sales", then "Advance exception requested" and "approved", all by the person who took it back.
- **Proof.** Rehearsed on the live database inside a rolled-back transaction on PID-00028: take back, then Approve PI & Create Order created an Order. Nothing was left behind and no order number was used up. Dossier 01, the last section.
