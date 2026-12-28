-- 20271082000000_portfolio_on_website.sql
--
-- Portfolio (owner, 28 Dec 2026): a tick to record that a project has been added to the website.
-- Adds one column (false for every existing project). Apply BEFORE the code that reads it is merged.
-- ROLLBACK: alter table public.portfolio_projects drop column on_website;

alter table public.portfolio_projects add column on_website boolean not null default false;

grant insert (on_website), update (on_website) on public.portfolio_projects to authenticated;
