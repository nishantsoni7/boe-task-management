# 2026-12-07 — Expenses: the payment mode is HDFC Prim, HDFC Sec, Cash or Other

The payment mode on an expense used to ask *how* it was paid: Cash, UPI, Bank Transfer, Credit Card, Debit Card, Cheque, Other. The owner wants it to say *which pocket paid*.

**What is offered now**

Add Expense, editing an expense and finishing a Quick Capture offer four modes: **HDFC Prim**, **HDFC Sec**, **Cash**, **Other**. A new form still starts on Cash.

**Older expenses**

No expense was changed. One saved as UPI or Debit Card still shows that in the list, the View window and the export, because nobody knows which HDFC account it left from.

- Editing an older expense shows its own mode as one extra choice, marked "(older)", so a remark can be corrected without changing the mode.
- The mode filter on the list offers the four current modes, then the five old ones under **Older**.

**Speaking an expense**

"HDFC primary" (or "prim", "main") and "HDFC secondary" (or "sec", "second") pick the account. "By UPI", "by card", "by cheque", "by transfer" or "HDFC" on its own do not say which account paid, so the form leaves the mode as it was and asks: *Heard "upi" — choose HDFC Prim, HDFC Sec, Cash or Other.* The example under the microphone now ends "by cash".

**Database change**

Migration `20270927000000_expense_payment_modes_hdfc.sql` re-creates the two rules that list an expense's payment modes (`expenses.payment_mode`, `expense_drafts.parsed_payment_mode`) so they also accept `hdfc` and `hdfc_sec`. The five old values stay accepted. No row is written, changed or removed.

It must be applied **before** the code is merged: without it the database refuses an expense saved as HDFC Prim or HDFC Sec.

**Not changed**

Choosing HDFC Prim or HDFC Sec does not tick "Paid from company account". The payment mode on received payments (Finance) is a separate list and is untouched.
