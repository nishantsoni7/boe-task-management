-- Pricing > Rates: the "behind Rates" list stops hiding the products whose OVERHEAD and MARGIN are your own
-- percentages (owner, 7 Dec 2026, piece 2 step 1 of the price-engine review).
--
-- WHY. A row of a taught case follows a Rates entry only when someone picked that entry from the dropdown while
-- teaching (`rate_key`, 20270830000000). Measured on the live database on 7 Dec 2026: of 143 rows in the 21
-- submitted cases, FOUR carry a rate_key, and all four are the overhead and margin percentages of two cases.
-- pricing_training_followers() returns only cases that have at least one rate_key row, so changing the overhead
-- or margin percentage in Pricing > Rates can list at most 2 of 21 products. The other 19 are silently left
-- behind, and the estimator goes on learning their stored prices.
--
-- An Overhead row IS the overhead percentage and a Margin row IS the margin percentage: the row's own kind says
-- so, so there is nothing to guess and nothing for anyone to tag. The screen therefore treats such a row as
-- following `oh` / `mg` even when no key was picked (followRates's `impliedPercents` option, used only by the
-- re-price list, NOT by a quotation's taught price box). This migration widens the function's filter to match,
-- so the list can see those cases at all.
--
-- WHAT CHANGES: pricing_training_followers() is re-created, the same as 20270830000100 in every other way (same
-- gate through pricing_training_actor(), same submitted-only filter, same columns, same rows per case, same
-- order, same limit 200, same grants), with ONE widened exists clause:
--      l.rate_key is not null
--   OR (l.calc->>'type' = 'percent' and l.kind in ('overhead', 'margin'))
--
-- NO table, column, row, policy or grant changes, so NO backup is needed (precedent 20270826000000). A merged
-- case is still excluded, because its status is 'merged' and this reads status = 'submitted' (20270922000000).
-- Nothing is re-priced by this: the list shows what differs and a person presses Re-price or Keep as taught.
-- Older code that does not send the new option simply gets the same cases it would have shown before.
--
-- Rollback: re-run the pricing_training_followers() block from 20270830000100_pricing_training_reprice.sql.

begin;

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
        -- A row that was linked by hand, OR an overhead / margin percentage, which is your own figure by its kind.
        and exists (select 1 from public.pricing_training_lines l where l.case_id = c.id
                      and (l.rate_key is not null
                           or (l.calc->>'type' = 'percent' and l.kind in ('overhead', 'margin'))))
      order by c.case_no
      limit 200
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_followers() from public, anon;
grant execute on function public.pricing_training_followers() to authenticated;

-- ── This migration checks itself. An assertion that fails aborts the whole thing. ──
do $$
declare d text; n int;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'pricing_training_followers';
  if d is null then
    raise exception 'ASSERT: pricing_training_followers is missing';
  end if;
  if d not like '%l.kind in (''overhead'', ''margin'')%' then
    raise exception 'ASSERT: the overhead / margin percentages are not in the filter';
  end if;
  if d not like '%l.rate_key is not null%' then
    raise exception 'ASSERT: a hand-picked rate_key row must still list its case';
  end if;
  if d not like '%c.status = ''submitted''%' then
    raise exception 'ASSERT: the submitted-only filter was lost';
  end if;
  if d not like '%rates_checked_at%' then
    raise exception 'ASSERT: rates_checked_at was lost, so Keep as taught would stop working';
  end if;
  if d not like '%limit 200%' then
    raise exception 'ASSERT: the limit was lost';
  end if;
  if d not like '%pricing_training_actor()%' then
    raise exception 'ASSERT: the gate was lost';
  end if;
  select count(*) into n from information_schema.routine_privileges
   where routine_schema = 'public' and routine_name = 'pricing_training_followers' and grantee in ('anon', 'public');
  if n <> 0 then
    raise exception 'ASSERT: must not be granted to anon or public, found %', n;
  end if;
end $$;

commit;
