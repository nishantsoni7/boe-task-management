-- The employee's ID on the NEW Minop machine, kept separate from
-- fingerprint_employee_code (the old machine's code, used by the Excel import),
-- because the two machines may number the same person differently and reusing
-- one column could mis-map the official import.
--
-- Private by construction: authenticated holds column-level SELECT on an
-- explicit list only (20260813000000), so a new column is unreadable from a
-- browser until someone grants it. Only service-role routes read or write it.

alter table public.users add column minop_user_id text;

alter table public.users
  add constraint users_minop_user_id_not_blank
  check (minop_user_id is null or btrim(minop_user_id) <> '');

-- One person per Minop ID. Matching is exact-string, like the fingerprint code.
create unique index users_minop_user_id_key
  on public.users (minop_user_id)
  where minop_user_id is not null;
