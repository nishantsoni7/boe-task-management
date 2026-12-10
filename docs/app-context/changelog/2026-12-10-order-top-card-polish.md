# 2026-12-10 — Confirmed Order: the top card, finished

Owner request, 10 Dec 2026: the top card of a Confirmed Order looked unfinished (6.5 / 10); the owner approved a mockup and asked for it to be built. CSS only. No SQL, no new data, no change to what any button does.

- The facts under the order number (ERP, Production, Order type, Due, Advance) are chips of one height. Green values tint their chip green, red ones red.
- The review notice is an amber strip across the top of the card (blue / red for those tones), the icon in a white circle, and its actions are real buttons.
- The four columns (PI, Product pictures, Design files, Client PO) share one small-caps label style; the PI column is a little wider; a file shows its count.
- A design file is one box: open on the name, download inside the same box.
- An empty Design files / Client PO is a dashed box, so it reads as "nothing yet", not as a missing button.
- The Internal highlight sits on a quiet band with an amber edge.
- Code: `src/app/globals.css` (the CONFIRMED ORDER: THE TOP OF THE PAGE block). Tests: `orderTopPanel.render.test.tsx`, `orderPiCard.render.test.tsx`. Dossier 01 (Confirmed Order page section).
