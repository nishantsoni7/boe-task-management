# 2026-12-21 — Incentives: the owner shares a structure page with the one person it is about

Owner request, 21 Dec 2026 (night): each senior must be able to open their own structure page, and nobody else's. Branch `feat/incentive-share-offer`. Migration `20271046000000_incentive_owner_share.sql` (adds two columns to `incentive_owner_docs` and four functions; changes no data).

## What changed

- **Database.** `incentive_owner_docs.shared_with` / `shared_at`. Only a structure page can be shared, and one page per person at most (a unique index).
  - Owner-only doors: `incentive_owner_share_people()` (active people, id and name) and `incentive_owner_doc_share(key, user)` (share, or stop with null). `incentive_owner_docs_list()` also says who each page is shared with.
  - The person's door: `incentive_my_offer()` takes **no argument** and answers for `auth.uid()` alone. It needs no module grant, only an active account. It returns the page, the owner's saved figures and the shared rule set without the calculator's own pay figures and samples.
- **Routes.** `GET /api/incentives/my-offer`, `GET /api/incentives/owner/people` and `POST /api/incentives/owner/docs/[key]/share`. Each refuses View As first, needs a signed-in session, uses the cookie session only and is never cached.
- **Screens.** On the owner's hub, under each structure page: "Share with…" (a list of people, with a confirmation) or "Shared with … / Stop sharing". The new page `/my-offer` (sign-in only, outside `/my-incentive`) draws the reader's own page with the same body as the owner's, at his saved figures, without "Adjust figures". It shows "Nothing has been shared with you yet" when nothing is shared. Its query is never kept in the device cache.

## Checks

- `offer.test.ts`: the SQL pinned (no argument, answers for the caller, one per person, the owner lock on every owner door, the rule set stripped); the helpers send no key or id from the person and never send a bad key or id; refused reads like missing; the routes and the screen.
- Rehearsed on the live database inside a transaction that was rolled back:
  - the owner shares two test pages;
  - each person reads only their own page;
  - a third person reads nothing;
  - every owner door and the table refuse a person;
  - stop sharing works;
  - anon cannot call the door;
  - nothing was left behind.
