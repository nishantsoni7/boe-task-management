# 2026-12-16 — Submit a Draft PI without payment (owner only)

Owner, on PID-00038 (Hilton Jaipur): he wants to turn a Draft PI into an Order and send it to Operations himself, with no payment. Only he may do it, and only with an exception reason.

Migration `20271032000000_pi_draft_without_payment.sql` replaces one function. No table or data change. APPLIED 16 Dec 2026 22:00 IST, before the merge.

- **Submit without payment.** On a Draft PI the owner account sees **Submit without payment** where the button otherwise reads "Submit with a reason". It opens the usual Submit dialog, which asks for one of the three reasons. The PI goes to Submitted and its advance exception is approved in the same step, whoever made the PI.
- **Approve PI & Create Order** makes the Order. For a PI whose exception he asked for and approved himself, it also approves production below 40% on that Order with the same reason, so Operations can accept it straight away. This covers his Take back as well.
- **Everyone else unchanged.** A salesperson's request still waits for an approver. Take back on a returned PI is unchanged. Any other admin still gets `ADVANCE_NOT_OWNER`. Internal details and the other submit checks still apply.
- **Trail.** "Submitted without payment", then "Advance exception requested" and "approved".
- **Proof.** Rehearsed on live inside a rolled-back transaction on PID-00038: Order 0555 was created, handed to Operations, and was ready for production at ₹0. Nothing was kept. See dossier 01, last section.
