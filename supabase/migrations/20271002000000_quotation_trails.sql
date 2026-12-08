-- Quotations: where a confirmed quotation stands on its way to an aligned Order (owner, 2026-12-08).
--
-- Release 3, second half, of "a lead marked Converted makes its PI draft". The salesperson had to open Order Management to
-- learn whether the PI draft was submitted, approved or aligned. One trail now shows on the lead, the quotation and the
-- Converted list: Quotation, PI draft, In review, Order confirmed, Aligned.
--
-- READ-ONLY. One new function, no table, no column, no data change. Nothing existing is replaced.
--
-- quotation_trails(p_leads, p_quotations) answers one row for every quotation that
--   * has a PI (quotations.pi_submission_id), and
--   * is named in p_quotations, or belongs to a lead named in p_leads, and
--   * the caller may see by the Quotations rule itself (quotation_actor + quotation_sees, the functions quotation_get asks).
-- Each row carries the PI's reference and status, the Order's number once the PI is approved, and whether Operations has
-- aligned it. It carries no ids to open and no money: what a person may OPEN is still decided by Orders' own rules.
-- Somebody with no Quotations access gets an empty list.
--
-- Rollback: drop function public.quotation_trails(uuid[], uuid[]);

create or replace function public.quotation_trails(p_leads uuid[], p_quotations uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  begin
    select * into a from public.quotation_actor();
  exception when insufficient_privilege then
    return '[]'::jsonb;
  end;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.linked_at desc nulls last, x.quote_no)
    from (
      select q.id as quotation_id, q.lead_id, q.quote_no, q.pi_linked_at as linked_at,
             s.draft_reference as pi_reference, s.status as pi_status,
             o.display_number as order_number,
             coalesce(o.status = 'cancelled', false) as order_cancelled,
             coalesce(o.production_alignment = 'aligned', false) as aligned
      from public.quotations q
      join public.order_submissions s on s.id = q.pi_submission_id
      left join public.orders o on o.id = s.order_id
      where (q.id = any (coalesce(p_quotations, '{}'::uuid[])) or q.lead_id = any (coalesce(p_leads, '{}'::uuid[])))
        and public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all)
      order by q.pi_linked_at desc nulls last
      limit 500
    ) x), '[]'::jsonb);
end $$;

revoke all on function public.quotation_trails(uuid[], uuid[]) from public, anon;
grant execute on function public.quotation_trails(uuid[], uuid[]) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.quotation_trails(uuid[], uuid[])', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.quotation_trails(uuid[], uuid[])', 'EXECUTE') then
    raise exception 'QUOTATION_TRAILS: the function must be callable by signed-in people only';
  end if;
  if (select provolatile from pg_proc where oid = 'public.quotation_trails(uuid[], uuid[])'::regprocedure) <> 's' then
    raise exception 'QUOTATION_TRAILS: the function must be read-only (stable)';
  end if;
end $$;
