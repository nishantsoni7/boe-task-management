# 2026-12-22 — Incentives: a pod picture and "Download as PDF" on the offer page

Owner request, 22 Dec 2026: show how the two pods work together in a picture, and let each person keep their page as a PDF on their own computer. Branch `feat/incentive-pod-map-pdf`. No SQL.

- `StructureBody.tsx`: the "Working together" section now opens with a small picture of the two pods (Pod 1 and Pod 2, each a senior and a junior; the juniors cover for each other, the seniors cover for each other). Numbers 1 to 4 match the steps beneath. Words only, no figures. On a phone it shows the two pods side by side without the middle labels.
- `MyOfferScreen.tsx`: a "Download as PDF" button in the "How to read this page" panel opens the browser's print window; the person picks "Save as PDF". `incentive.module.css`: when printing, the side menu, the page header and the button are hidden, so only the page prints.
- Styles `.podMap` in `ownerPage.module.css`.

The new rows on the two pages (punctuality, lead board, tickets, approvals, dispatch, weekly pipeline, the pods' orders and leads) and the new role name are page content, kept outside this repository.

Checks: `offer.test.ts` (print window, hidden menu, the map holds no figures); incentive tests, type check, lint and the private figure scan are clean. The printed layout has not been checked in a browser.
