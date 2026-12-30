# Module dossier 34: Portfolio

Written 2026-12-28 with step 1 (branch `feat/portfolio-step1`). The code is the truth.

## 1. Purpose and users
One central place for BOE's projects and their photos, filtered by city and category (owner's request, 28 Dec 2026:
photos and project names were scattered across people, with no process). One named person should own it (not yet named).

## 2. Status
Step 1 live 2026-12-28 (#1431, `20271080000000` applied). "Added to website" live the same day (#1433,
`20271082000000` applied). Drag-and-drop and bulk actions: #1453. Steps 2 and 3 not built.

## 3. Pages
- `/portfolio`: cards, search, city / category / Important-only and website filters (in the URL), Add project
  (with drag-and-drop photos, "Save and add another"), Add many (a pasted list, one `name, city` per line).
- Select mode (`edit`): set city / category / Important / website, or Remove, on every
  ticked project. Only projects on screen are changed. "Show removed" lists removed projects and restores them.
- `/portfolio/[id]`: site photos, factory and product photos (drag-and-drop, multiple remove), details form,
  Remove from portfolio.
- No API routes: the browser reads and writes under row-level security.

## 4. Database (`20271080000000_portfolio_projects.sql`)
- `portfolio_projects` (only `name` required), `portfolio_photos` (`kind` site / factory).
- Private bucket `portfolio-photos`, JPEG only, 5 MB; the browser resizes to 2000 px and converts before upload.
- `portfolio_can(action)`; restrictive `module_entry_open('portfolio')` gate on both tables.

## 5. Permissions
`view`, `create`, `edit`. Nobody by default except the Admin role; granted per person on the Access page.

## 6. Rules
- Year and client permission are off every screen (owner, 29 Dec 2026). The `year` and `client_allows` columns stay;
  the app no longer reads or writes them.
- A project is never deleted: Remove sets `removed_at`; "Show removed" restores it.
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
Owner of the portfolio; signed-in try-out. Old projects were loaded on 2026-12-29 from the owner's sheet (residential,
sample, repeat and person-name-only orders left out; client-name-only entries await the owner). The list is kept outside
git (public repo): `BOE-Development/temporary/portfolio-import/`.

## 12. Recheck before changing
`20271080000000`, `src/components/portfolio/`, `src/lib/portfolio/`.
