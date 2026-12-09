# 2026-12-09 — Make PI draft runs on the server (the bigger speed change)

Measured on QT-N-01031 (4 lines): the slow part of "Make PI draft" was the salesperson's computer building the Excel PI (with the pictures), the office line uploading it (0.85 s for 441 KB), and the server downloading and reading it again (1.4 s). The server and the database are both in Mumbai. No SQL.

- **One request.** "Make PI draft" now sends only the quotation to `/api/quotations/make-pi`. Next to the database, the server reads the quotation and collects its pictures, builds the same Excel PI, creates the draft and stores the file under it. It then runs Orders' own checks, lease, reading and save (`processDraftFor`, the same steps as an uploaded PI) and links the quotation. The browser then moves the lead and opens the PI, as before.
- **Same rules.** Everything runs with the person's own session, so the quotation rules, storage rules and Orders permissions decide exactly as before; the route holds no privilege of its own. The Excel file is still made and stored, so Submit and the Order's Excel download work as before.
- **Extra pictures** (swatches, drawings) are made 800 px JPEGs on the server with sharp, as the browser did.
- **The pop-up** shows "Making the PI draft…" then "Moving the lead to Converted…"; the five browser steps are gone. With no answer from the server it says to look in PI Drafts before trying again.
- **Upload PI is unchanged:** its route signs in, then runs the same `processDraftFor`.

Expected: about 2 to 3 s from the press to the PI, against about 4.7 s. The first press after a quiet spell may add up to a second while the server starts. The live records will be read again after the next PI to compare.
