# Module dossier 34: Portfolio

Written 2026-12-28 with step 1 (branch `feat/portfolio-step1`). The code is the truth.

## 1. Purpose and users
One central place for BOE's projects and their photos, filtered by city and category (owner's request, 28 Dec 2026:
photos and project names were scattered across people, with no process). One named person should own it (not yet named).

## 2. Status
Step 1 live 2026-12-28 (#1431, `20271080000000` applied). "Added to website" built the same day (branch
`feat/portfolio-website-flag`, `20271082000000` not applied). Steps 2 and 3 not built.

## 3. Pages
- `/portfolio`: cards, search, city / category / year / Important-only and website filters (in the URL), Add project.
- `/portfolio/[id]`: site photos, factory and product photos, details form, Remove from portfolio.
- No API routes: the browser reads and writes under row-level security.

## 4. Database (`20271080000000_portfolio_projects.sql`)
- `portfolio_projects` (only `name` required), `portfolio_photos` (`kind` site / factory).
- Private bucket `portfolio-photos`, JPEG only, 5 MB; the browser resizes to 2000 px and converts before upload.
- `portfolio_can(action)`; restrictive `module_entry_open('portfolio')` gate on both tables.

## 5. Permissions
`view`, `create`, `edit`. Nobody by default except the Admin role; granted per person on the Access page.

## 6. Rules
- A project is never deleted: Remove sets `removed_at` (no screen to restore yet).
- A photo removal is permanent (the confirm says so).
- Order number is free text; it is not linked to `orders` in step 1.

- **Important project** (star) is the `showcase` column. **Added to website** (`on_website`, `20271082000000`) is a
  hand-ticked record; nothing checks the website itself.

## 7. Notifications
None.

## 8. Planned (agreed outline, not built)
- Step 2: every confirmed order lands in **To decide** (Add / Skip with reason); **Collect photos** with a person and a
  due date after dispatch; counts and overdue.
- Step 3: share a filtered set with a client (PDF or link).

## 9. Traps
- HEIC photos cannot be decoded by most browsers; the upload says to use JPG or PNG.

## 10. Tests
`src/lib/portfolio/portfolio.test.ts`. The migration was rehearsed on an in-memory Postgres with stub tables
(2026-12-28); that does not prove the real schema.

## 11. Open items
Owner of the portfolio; signed-in try-out; bulk list import of old projects (a 13 Nov ClickUp running-orders backup is a
possible source).

## 12. Recheck before changing
`20271080000000`, `src/components/portfolio/`, `src/lib/portfolio/`.
