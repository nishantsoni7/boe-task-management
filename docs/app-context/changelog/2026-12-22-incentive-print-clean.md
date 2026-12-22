# 2026-12-22 — Incentives: the printed page is only the page

Found while checking "Download as PDF" on a temporary copy of the offer page, 22 Dec 2026. Branch `feat/incentive-print-clean`. CSS only, no SQL.

- `incentive.module.css`: when the offer page is printed (Save as PDF), the how-to panel is hidden too, so the PDF is the designed page itself, without the side menu, header, button or panel.
- The print selectors that hide the app shell now name a local class (`:has(.howTo)`), so the file is valid for every CSS-module loader, including webpack; only the offer page is affected.

Checked on a temporary copy with the real app shell classes: the printed PDF holds no menu text, header, button or panel.
