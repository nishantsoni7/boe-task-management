# 2026-12-28: Portfolio, step 1 (branch `feat/portfolio-step1`)

New module at `/portfolio`: projects with city, category, year and photos, and filters. Dossier `modules/34-portfolio.md`.

- Migration `20271080000000_portfolio_projects.sql` (two new tables, private bucket, module registration). **Not applied.**
- Order: apply the migration, then merge.
- Rollback: the block at the top of the migration.
