# 2026-12-28: Portfolio, important projects and "Added to website" (branch `feat/portfolio-website-flag`)

Showcase is now called **Important project** (same star, same column). New **Added to website** tick, card badge and filter.

- Migration `20271082000000_portfolio_on_website.sql` (one column). **Not applied.** Apply, then merge.
- Rollback: `alter table public.portfolio_projects drop column on_website;`
