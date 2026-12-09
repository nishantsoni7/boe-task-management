# 2026-12-09 — Make PI draft, faster (phase 3 of 4: four small fixes)

Measured first, from the live records of the one PI made from a quotation so far (QT-N-01031, 4 lines, 4 pictures): 5.25 s from "Negotiating" to "linked". Of that, 2.1 s was collecting the pictures and building the Excel PI on the salesperson's computer, 0.85 s creating the PI and uploading the file, 1.4 s the server reading the file, 0.36 s the server storing the 4 pictures one by one, and 0.44 s linking. No SQL.

- **The Excel and PI code is fetched when the pop-up opens**, while the person reads it, not after they press Make PI draft.
- **A Draft quotation moves to Negotiating while the pictures load**, instead of before. Making the PI waits for it before creating anything, so if the move fails, nothing is made, as before.
- **Main and extra pictures download in one wave**, not one set after the other.
- **The server stores product pictures four at a time** instead of one by one (about 0.12 s each before). Every picture this attempt stored is recorded before any failure is read, so a failure still removes only what this attempt stored, and the first failing picture still decides the answer.

Expected: about 0.5 to 1 s saved on a small PI and 2 to 3 s on a 20-line PI, plus the code download on the first PI of the day. The two biggest costs remain (building the Excel file, and the server reading it back); removing them needs the server to make the PI from the quotation directly, a bigger change for a separate plan. The same records will be read again after the next PI to compare.
