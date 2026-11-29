-- Pricing > Rates: the list of taught cases that are behind Rates, and "Keep as taught" (owner, 29 Nov 2026, from the mock-up he
-- approved and his answers the same day: a re-priced case is submitted straight away; "Keep as taught" lasts until that rate changes
-- again). Part 2 of 2: part 1 (20270830000000) made a row remember which Rates entry it follows (rate_key).
--
-- Adds ONE column and TWO functions; no existing function, row or status changes:
--   pricing_training_cases.rates_checked_at  new, nullable timestamptz: when a person last said "keep this case as taught". A case is
--                                            behind a rate again only when that rate changes AFTER this moment. Null = never kept.
--   pricing_training_followers()             the submitted cases with at least one row that follows a Rates entry, with every row, so the
--                                            page can work out what is behind. Pricing view, like pricing_training_list().
--   pricing_training_keep(uuid)              sets rates_checked_at to now for one case. Pricing create, like submit. It does not touch the
--                                            status, the rows, updated_at or the history, so the case keeps counting for the estimator.
-- Re-pricing a case needs no new function: the page saves the case at today's rates with pricing_training_save and submits it with
-- pricing_training_submit, so it is logged as 'saved' and 'submitted' with both totals, and the reason is written on the case with
-- pricing_training_message. pricing_training_get returns every column of a case, so it needs no change.
--
-- Rollback: drop function public.pricing_training_followers(), public.pricing_training_keep(uuid);
--   alter table public.pricing_training_cases drop column rates_checked_at;

begin;

alter table public.pricing_training_cases add column rates_checked_at timestamptz;

create or replace function public.pricing_training_followers()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.case_no) from (
      select c.id, c.case_no, c.name, c.variant, c.status, c.width_in, c.depth_in, c.height_in, c.rates_checked_at, c.updated_at,
             (select jsonb_agg(to_jsonb(l) - 'case_id' order by l.position) from public.pricing_training_lines l where l.case_id = c.id) as lines
      from public.pricing_training_cases c
      where c.status = 'submitted'
        and exists (select 1 from public.pricing_training_lines l where l.case_id = c.id and l.rate_key is not null)
      order by c.case_no
      limit 200
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_followers() from public, anon;
grant execute on function public.pricing_training_followers() to authenticated;

create or replace function public.pricing_training_keep(p_id uuid)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_TRAINING_FORBIDDEN: you may not keep cases as taught' using errcode = '42501';
  end if;
  update public.pricing_training_cases set rates_checked_at = now() where id = p_id;
  if not found then
    raise exception 'PRICING_TRAINING_NOT_FOUND: this case does not exist' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.pricing_training_keep(uuid) from public, anon;
grant execute on function public.pricing_training_keep(uuid) to authenticated;

-- Self-assertions, run at apply time: the column is empty everywhere, both functions are open to signed-in people only, and the
-- cases table is still closed.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pricing_training_cases' and column_name = 'rates_checked_at' and is_nullable = 'YES') then
    raise exception 'pricing_training_cases: rates_checked_at must exist and be nullable';
  end if;
  if exists (select 1 from public.pricing_training_cases where rates_checked_at is not null) then
    raise exception 'pricing_training_cases: no case may start as kept';
  end if;
  if has_table_privilege('authenticated', 'public.pricing_training_cases', 'select') or has_table_privilege('anon', 'public.pricing_training_cases', 'select') then
    raise exception 'pricing_training_cases: the table must be closed';
  end if;
  if has_function_privilege('anon', 'public.pricing_training_followers()', 'execute') or has_function_privilege('anon', 'public.pricing_training_keep(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.pricing_training_followers()', 'execute') or not has_function_privilege('authenticated', 'public.pricing_training_keep(uuid)', 'execute') then
    raise exception 'pricing_training_followers and _keep: open to signed-in people only';
  end if;
end $$;

commit;
