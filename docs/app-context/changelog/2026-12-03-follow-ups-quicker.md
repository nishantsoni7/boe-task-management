# 2026-12-03 — Follow-ups: type straight into a person's box (no SQL)

- **Why.** Owner, 3 Dec 2026, after using the live page: boxes were slow to make, points could only be added from one box at the top, and names came from a long dropdown (rated 7/10). Mockup version 3 approved the same day.
- **What.** Every box has its own "Add a point, press Enter" line; a row of one-tap names starts a box; "+ Person" or the N key finds anyone by typing (an unknown name makes a new one), also used for Move and "Add to follow-up"; a round tick marks done; a point's wording can be edited; empty boxes stay; boxes hold their places while typing and are ranked again when the page is opened. The large banner is a slim bar; Self Task / Delegate Task are no longer shown on this page.
- **Database.** None. A person's box cannot be removed or renamed (no grant for it).
- **Rollback.** Revert the code.
- **Tests.** `src/lib/followUps/followUps.test.ts`; the real board rendered with made-up data in headless Edge and clicked through by script.
- **Not checked.** Signed in on the live site, on a real phone, drag and swipe by hand.
