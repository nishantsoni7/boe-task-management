# 2026-12-16 — Draft Orders (ClickUp): products saved like a Confirmed Order

Owner: "convert all Draft orders from click up to proper order list as we have for the confirmed orders ... Currently it reads the excel whenever we open the order ... without any of my intervention". The section stays separate.

Migration `20271026000000_clickup_order_sheets.sql` (two closed tables, two server-only functions; nothing existing touched).

- **Read once, saved.** A job (`/api/orders/clickup-drafts/convert`, every 10 minutes) reads each order's Excel once and saves the products, pictures and totals. It carries on by itself until every order is done, tries a failure again up to five times, and picks up a later import. All order numbers now, not only 300 and up.
- **The list** has Confirmed Orders' columns and sorting. Product Value is the PI's subtotal; "Check value" when ClickUp's figure is more than 1% away. Products says the number of lines, or Not read / No Excel / Waiting.
- **The order page** opens from the saved products, in a Confirmed Order's columns. Choosing another Excel saves that one.
- **On the real backup:** 332 of 521 orders saved, 176 have another Excel layout, 13 have no Excel. Open orders: 70 of 84.
- **Not built:** payments, dispatch and status changes on these orders. Dossier 01 "Draft Orders (ClickUp)".
