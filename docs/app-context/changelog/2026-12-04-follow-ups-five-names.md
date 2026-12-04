# 2026-12-04 — Follow-ups: the names row shows five names, not ten (no SQL)

- **Why.** Owner, 4 Dec 2026, after seeing the ten-name row live: "Keep names visible till Rakesh only. Rest will be through search bar."
- **What.** The row shows 5 names instead of 10 (`FACES`). The order rule is unchanged: most points first, ties in his starting order, so with the points seen on his screen that morning it should read Mahendra, Dhruv, Nitish, Jasvi, Rakesh. The longer starting list stays in the code: it only decides who fills a place when one of the five is not an active user. Everyone else is under "Search all names…".
- **Database.** None.
- **Rollback.** Revert the code.
- **Tests.** None new: one number changed; `src/lib/followUps/followUps.test.ts` covers the order rule.
- **Not checked.** In a browser, signed in or on a phone.
