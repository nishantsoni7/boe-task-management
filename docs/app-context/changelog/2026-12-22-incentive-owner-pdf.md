# 2026-12-22 — Incentives: the owner can download each page as a PDF; the printed page breaks by section

Owner requests, 22 Dec 2026: (1) the admin should also have the Download option, to share a page with the concerned person; (2) the printed page must not cut content from one page to the next or leave large empty spaces: divide it section by section, and move a section to the next page if it would be cut. Branch `feat/incentive-owner-pdf`. CSS and one button, no SQL.

- `OwnerStructureScreen.tsx`: a "Download PDF" button in the owner bar, beside "Adjust figures". It opens the browser's print window; choose "Save as PDF". The owner bar itself does not print. It prints the figures on screen (the saved ones, unless "Adjust figures" is in use).
- `ownerPage.module.css` (print): every section starts on a new page; no card, table row, step or heart line is cut in two; a long section (the month workings) carries on to the next page between cards, so a tall row no longer leaves a blank page behind it.
- `MyOfferScreen.tsx`, `incentive.module.css`: the how-to panel's download row has its own spacing (room above and below, button and hint on one row, text aligned with the panel).
- `incentive.module.css` (print): the rules that hide the side menu and header apply to every incentive page that uses the page wrapper, so the owner's pages print clean too.

Checked by printing the real page of each person on a temporary copy (since deleted): 12 pages each, every section on its own page, no card cut. Tests, type check, lint and the private figure scan are clean.
