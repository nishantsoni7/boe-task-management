# 2026-12-10 — PI page: a summary band, and each fact said once

Owner request, 10 Dec 2026. Mockup agreed first. No SQL.

- The PI Draft page opens with one summary band of six cells: Order number, Stage, Salesperson, Confirmed, Dispatch due and Grand total.
- The client is named once, as the page title, with the draft reference under it. The Client section has a Contact button for the phone and addresses.
- Internal order details no longer repeats the dates or the salesperson the band shows, unless they are missing.
- The Products header shows the number of lines; the piece total is in the totals row.
- The latest three activity events are a full-width card at the very bottom of the page; "All activity" opens the full trail under it.
- Edit PI is the only solid button; Add payment is a soft brand button.
- Code: `PiTopCard`, `PiRecentActivity` (`piDetailSections.tsx`), `bandTotal` (`piDetailView.ts`), the `.pi-band` styles in `globals.css`. Dossier 01, section "PI Draft page — summary band".
