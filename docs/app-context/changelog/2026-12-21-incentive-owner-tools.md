# 2026-12-21 — Incentives: owner-only tools (private pages and the senior calculator)

Owner request, 21 Dec 2026. Branch `feat/incentive-owner-tools`. One migration, `20271044000000_incentive_owner_tools.sql` (structure only: NOT applied until the owner says so). No figure, rate, target or person's name is in the repository; the content is loaded from a private file kept outside git, after the owner's yes.

- **"Owner only"** in the Incentives menu (lock icon), visible to the owner's account alone. It opens a hub of private pages and a calculator: `/my-incentive/owner`, `/my-incentive/owner/calculator`, `/my-incentive/owner/<key>`.
- **Private pages** are stored single-file HTML pages drawn in a sandboxed frame (scripts allowed for the page's own buttons, no access to the app's session).
- **Senior incentive calculator:** a month's orders worked out line by line under today's scheme and under the proposed one, side by side, with the team reward on the juniors' orders (a cap on any one order) and an optional pod bonus. Every rule value comes from the database; the screen starts from the stored rule set and each box can be changed to try another month or offer.
- **Who:** new protected permission `incentives.owner_tools` (deny by default, explicit grant, seeded for the owner's account only) AND the database door checks the owner's account itself, so a grant made to anybody else, an administrator included, opens nothing. A refused caller and a page that does not exist get the same plain "This page is not available." The pages and routes refuse View As.
- **Database:** `incentive_owner_docs` (closed to every client role: RLS on, no policy, created empty, no write door), `incentive_assert_owner()` (internal), `incentive_owner_docs_list()`, `incentive_owner_doc_read(key)`.
- The existing Incentives engine and every existing screen and door are unchanged.
- Tests: `senior.test.ts`, `ownerTools.test.ts`; executed rehearsal `supabase/tests/incentives_owner_tools_rehearsal_footer.sql` (REHEARSAL OK, rolled back). Dossier `modules/32-incentives.md` section 13.
