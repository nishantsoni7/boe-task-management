-- Follow-ups (owner, 25 Dec 2026): optional details on a point, kept apart from the dated discussion notes.
-- One nullable column; the table's owner-only policy and its grants (20270910000000) already cover it. No row changes.
-- Rollback: alter table public.follow_up_items drop column details;

begin;

alter table public.follow_up_items
  add column details text null check (length(btrim(details)) between 1 and 2000);

do $$
begin
  -- One call each: a comma list in has_column_privilege means any of them, not all.
  if not has_column_privilege('authenticated', 'public.follow_up_items', 'details', 'select')
     or not has_column_privilege('authenticated', 'public.follow_up_items', 'details', 'insert')
     or not has_column_privilege('authenticated', 'public.follow_up_items', 'details', 'update')
     or has_column_privilege('anon', 'public.follow_up_items', 'details', 'select') then
    raise exception 'FOLLOW_UP_DETAILS: column privileges are not as intended';
  end if;
end $$;

commit;
