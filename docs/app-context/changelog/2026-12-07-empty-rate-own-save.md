# 2026-12-07 — Pricing → Rates: a rate that was never entered now has its own Save

The owner's **Rates to review** card on For you would not go away, even after opening the rates page.

**Why it stayed**

The card is not a message that clears when it is read. It stays while a rate is missing or overdue. On 6 Dec a new chair rate, **Metal finish (powder coating or plating)**, was added with no value, for the owner to type. A rate with no value is due at once, so the card appeared and stayed.

On the rates page that empty row gave no working way out:

- It offered **Still right**, which keeps a rate as it is. With no rate to keep, it sent zero, and the database refuses a rate of zero.
- The page shows **Save** only in a bar that appears after something is typed. Before typing there was no Save anywhere on the page.

**What changed**

A rate that was never entered now reads **"No rate yet: type it, then Save this rate"**. The Save button sits in the row itself. It is grey until a rate is typed, and then saves it (the bar at the bottom still appears and still works). **Still right** is no longer offered on an empty rate.

Saving the rate clears the card at once.

Rates that already have a value are unchanged: **Still right** is still offered when one is due for review.

**Database change**

None. One screen file and its test.
