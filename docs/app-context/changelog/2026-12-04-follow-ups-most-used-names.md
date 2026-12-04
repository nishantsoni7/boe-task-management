# 2026-12-04 — Follow-ups: the names row shows the people used most (no SQL)

- **Why.** Owner, 4 Dec 2026: the row of one-tap names showed the first six staff in A to Z order. He wants it to work like favourites on a phone: the people he follows up with most on top, everyone else under search.
- **What.** The row shows 10 names: whoever has the most points first (done points count, deleted ones do not); ties follow his starting order (Nitish, Mahendra, Dhruv, Jasvi, Rakesh, Ashok, Mohit, Prerna, Saksham, Namrata, matched on first name), then the name. A person who already has a box stays in the row (his choice) and a tap puts the cursor in that box. The row is ranked when the page opens and holds its order while points are added. The label reads "Add a point for:".
- **Database.** None.
- **Rollback.** Revert the code.
- **Tests.** `src/lib/followUps/followUps.test.ts` (new case for the row order); the three changed files type-checked and linted.
- **Not checked.** In a browser, signed in or on a phone; that the three starting names not on his screen today (Rakesh, Prerna, Saksham) are active users.
