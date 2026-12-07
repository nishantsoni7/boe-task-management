# 2026-12-07 — Pricing Training: the list of questions is yours (switch off, add your own, ask again)

Since this morning Training asks six fixed questions about each taught product. Until now nobody could switch one off, add a question, or change an answer once given.

**What is new**

- **Pricing → Training → Questions** (button on the Training page, admin only to change; others can read it).
- **Standing questions**: the six built-in ones, each with an "Ask this" switch. Example: if "What does this row cover?" is a nuisance, untick it and no product is asked it any more. Old answers stay.
- **Your own questions**: choose the kind of product (or "Every kind"), write the question, and choose how it is answered: a number (with a unit such as m or kg), a few words, or yes or no. Example: for Sofa, "How many metres of fabric?" answered with a number in m. Every sofa is then asked it once, in "Questions waiting" and on the product's own page. A question can be changed or switched off later.
- A product's kind is the one chosen on it; until someone chooses, it is what the name says ("Booth Sofa" is a sofa).
- **Ask again** on a product page, under "Already answered": forgets that answer so the question comes back. A size, a wood or a material that was typed in has no such button, because it is on the product itself now and is changed there.

An answer to your own question is only remembered; it changes no price.

Migration `20270919000000_pricing_training_questions.sql`: one new table (closed to the browser) holding the six built-in questions, all on, and three new functions. No existing row or price is changed. Rehearsed in a rolled-back transaction against the live database (state identical before and after), not yet applied.

This is part 1 of step B. Part 2 (Training proposes questions from what is usual for a kind of product, for the admin to approve) and piece 3 (same and related products) are not built. A question of your own cannot be deleted, only switched off.
