# 24 Dec 2026: one switch per section for Order Management

- Five sections can each be given alone: Orders and PIs (Dashboard, Confirmed Orders, PI Drafts, My pod), Dispatch plan, Sales performance, Sample BDPI and Customize image training. A section that is off is gone from the menu, its address goes to the first section the person holds, and the database refuses its data.
- Confirmed Orders and PI Drafts stay one section: an approved PI becomes the order, and the dashboard reads both.
- Sample BDPI has its own switch and its own "Add and change them" tick; it used to follow the Payment plan's two permissions.
- Access says "Sees every order, because they are in Operations" beside such a person. The rule itself is unchanged.
- Migration `20271064000000_orders_sections.sql` (three actions, a copy of what people hold today, 17 functions and 39 row rules narrowed; nobody gains or loses access) must be applied BEFORE the deploy. Rollback is in its header. Dossiers 01 and 09.
