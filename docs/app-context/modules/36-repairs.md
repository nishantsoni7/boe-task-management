# Module dossier 36: Repairs

Written 2026-12-31 (branch `feat/repairs`). The code is the truth.

## 1. Purpose and users
Problems reported after delivery, tied to an order and a product, and a city-by-city list of people who can repair
furniture (owner's request, 31 Dec 2026; "very minimal and functional"). Salespeople report, customer service handles,
the owner or a named approver approves.

## 2. Status
Built, NOT live. `20271098000000` must be applied by the owner BEFORE the merge. Then grant access per person (section 5).

## 3. Pages
- `/repairs`: Open / Waiting on you / Resolved, search. What waits on the reader comes first, then the oldest.
- `/repairs/new`: order, product (with pictures), photos and videos, the problem, pieces, city. `?order=<number>` is how the
  Order page opens it. An order without a product list takes a typed product.
- `/repairs/[id]`: approval box, problem, photos and videos, comments ("Ask someone"), plan, client contact.
- `/repairs/vendors`: vendors by city and by what they are good at, with the repairs each one did for us.
- Order page: one **Repairs** row. Home: launcher card and For you.
- `/api/repairs/pictures`: signs product pictures; the rows are read as the signed-in person first.

## 4. Database (`20271098000000_repairs.sql`)
- `repair_issues`, `repair_entries` (comments and every decision, one trail), `repair_media`, `repair_vendors`.
- Private bucket `repair-media`: JPEG, MP4, MOV, WEBM, 3GP, 50 MB a file. Photos are shrunk to 2000 px before upload; videos go
  up as they are, by a signed link with progress. A file is readable only by people who can read its issue.
- The app reads tables under row-level security and writes only through functions: `repair_report`, `repair_comment`,
  `repair_plan`, `repair_decide`, `repair_resolve`, `repair_reopen`. Vendors are written directly under their own rules.
- An issue copies the order number, project, product and picture path when it is reported, so it reads the same later.
- `repair_waiting()` is the ONE answer to "what waits on me": the list, the count, and For you.

## 5. Permissions
Nobody by default except the Admin role; granted per person on the Access page.
- `view`: repairs they reported, repairs on orders they can see, repairs where they were asked; all vendors.
- `create` (Report repairs): report, and save vendors. Can search every old ClickUp order by number, project and city
  (never its prices or phone).
- `edit` (Handle repairs): customer service; sees every repair, plans, starts, resolves, opens again.
- `approve` (Approve repairs): sees every repair, approves or rejects. Alerts and the "Waiting for ..." line follow this grant.

## 6. Rules
- Customer service may start a repair without approval. Once approval is asked or refused, it cannot start until it is
  approved, and a cost above the approved one needs approval again.
- A plan being changed by two people: the second save is refused (`version`).
- A question stays open until that person comments. Each question is separate.
- Any issue can be closed without a repair, with a reason. Nothing is deleted.
- The client's name and phone are shown only to people who handle or approve.
- One phone number is one vendor.

## 7. Notifications
`repair_notice` (Orders inbox; `entity_id` = the issue): reported, asked, replied, approval asked, approved, rejected, resolved,
opened again. For you item `repairs` (Optional, on by default).

## 8. Left out on purpose
Vendor ratings, who pays, a link where the client uploads files, connecting the Meetings repair review.

## 9. Traps
- Most repairs are on old ClickUp orders; only about a fifth of them have a city, so the form asks for it.
- Enter in the plan form presses the FIRST button in the page order, which is "Ask for approval". Do not reorder them.
- The plan form and an open photo live in the address (`?form=`, `?photo=`), so the phone's Back closes only them.

## 10. Tests
`src/lib/repairs/repairs.test.ts`. `supabase/tests/repairs_assertions.sql` (61 checks) runs inside a rolled-back rehearsal of the
migration. On 2026-12-31 every page was also used, at phone and desktop size, on a local Supabase with made-up data: real
uploads, a dropped upload and its retry, the video, every step from report to resolved, and what each role can see.

## 11. Open items
Owner: apply the migration, give access, first try-out on real phones. Not tried: a video near 50 MB on mobile data, an iPhone.
For you reads repairs with its own request; move it into `for_you_bundle` when that function is next changed.

## 12. Recheck before changing
`20271098000000`, `src/components/repairs/`, `src/lib/repairs/`, `src/app/orders/[id]/page.tsx` (one row).
