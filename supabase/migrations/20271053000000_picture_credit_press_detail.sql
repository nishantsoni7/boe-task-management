-- 20271053000000_picture_credit_press_detail.sql
--
-- What each paid picture press was for (owner, 23 Dec 2026): the Picture credits page tells a first picture from an
-- edit and from the same thing made again. The routes write both columns just after taking the credits; older
-- rows stay null and the page works out what it can (src/lib/imageCredits/usage.ts).
--
-- Two nullable columns only. No row, function or access changes.
--
-- ROLLBACK: revert the code; the columns can stay, or be dropped in a later migration.

alter table public.image_credit_ledger add column if not exists action  text check (action in ('new', 'edit'));
alter table public.image_credit_ledger add column if not exists subject text check (char_length(subject) <= 400);
