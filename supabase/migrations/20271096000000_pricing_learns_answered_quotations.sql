-- Pricing: the estimator learns from every quotation a senior has priced for sales (owner, 31 Dec 2026: "As soon as I share
-- quotations, it should by default start studying").
-- When a salesperson asks a senior and the senior answers, the quotation keeps the status "draft", and the price points read
-- only sent, negotiating, confirmed and lost. So 29 answered quotations (366 usable prices) were never learned.
--
-- Changes (no table, column or row changes, so no backup is needed):
--   new   pricing_quotation_answered(quotation)  internal (no client may call it): a senior answered and no question is open
--   re-created from the LIVE definitions (20270906000000 as changed by 20271062000000, and 20270824000000):
--         pricing_pool(text[], uuid)   an answered draft is included; answered and still open (draft, sent, negotiating) is 'approved'
--         pricing_all_points(uuid)     an answered draft is included, as 'quote' (an open price)
-- A draft nobody answered stays out, as before; so does a price set by "Use" and not changed (the echo guard).
-- shortcut: a price the salesperson changes after the answer still counts as the senior's; keep the answered prices on the
-- request if that proves common.
--
-- Rollback: run pricing_pool from 20270906000000 with module_section_open('quotations', 'use_quotations') in its first check,
-- and pricing_all_points from 20270824000000, then drop function public.pricing_quotation_answered(uuid);

begin;

create or replace function public.pricing_quotation_answered(p_quotation uuid)
returns boolean language sql stable set search_path = public, pg_temp
as $$
  select exists (select 1 from public.quotation_requests r where r.quotation_id = p_quotation and r.status = 'answered')
     and not exists (select 1 from public.quotation_requests r where r.quotation_id = p_quotation and r.status = 'pending')
$$;
revoke all on function public.pricing_quotation_answered(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pricing_pool(p_words text[], p_exclude uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not (public.module_section_open('quotations', 'use_quotations') or public.module_entry_open('pricing')) then
    raise exception 'PRICING_FORBIDDEN: neither Quotations nor Pricing is open to you' using errcode = '42501';
  end if;
  if coalesce(array_length(p_words, 1), 0) = 0 or array_length(p_words, 1) > 40 then
    raise exception 'PRICING_INVALID: ask for 1 to 40 words' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('name', x.name, 'p', x.p, 'at', x.at, 'k', x.k, 'q', x.q, 'dims', x.dims,
                                        'material', x.material, 'finish', x.finish, 'client_type', x.client_type)
                     || case when x.f is null then '{}'::jsonb else jsonb_build_object('f', x.f - 'note' - 'confidence') end
                     order by x.at desc)
    from (
      select * from (
        select i.product_name as name, i.cost_per_piece::numeric as p, s.approved_at as at, 'order' as k, i.quantity::numeric as q,
               i.dimensions as dims, i.material, i.customization as finish, null::text as client_type, pf.facts as f
        from public.order_submission_items i join public.order_submissions s on s.id = i.submission_id
        left join public.pricing_photo_facts pf on pf.image_key = 'order-files/' || i.image_storage_path
        where s.status = 'approved' and s.approved_at > now() - interval '3 years' and i.product_name is not null
          and public.quotation_name_words(i.product_name) && p_words
        union all
        select l.name, l.unit_price::numeric, p.pi_date::timestamptz, 'order', l.qty::numeric, l.size_text, l.material, l.customization, p.client_type, null::jsonb
        from public.pricing_learning_lines l join public.pricing_learning_pis p on p.id = l.pi_id
        where not l.left_out and not p.left_out and p.pi_date > (now() - interval '3 years')::date
          and public.quotation_name_words(l.name) && p_words
        union all
        select l.name, l.unit_price::numeric, q.updated_at,
               case when q.status = 'confirmed' then 'won' when q.status = 'lost' then 'lost'
                    -- Before the review check: quotation_price_state is slow, and it ran for every answered line (17 ms became 1,700).
                    when public.pricing_quotation_answered(q.id) then 'approved'
                    when exists (select 1 from public.quotation_price_reviews r where r.quotation_id = q.id and r.decision = 'approved')
                         and public.quotation_price_state(q.id)->>'state' = 'approved' then 'approved'
                    else 'quote' end,
               coalesce(l.qty_fixed, l.qty_per_unit * coalesce(ar.multiplier, 1)),
               l.size_text, l.material, concat_ws(' ', l.finish, l.spec), q.client_type, pf.facts
        from public.quotation_lines l join public.quotations q on q.id = l.quotation_id
        left join public.quotation_areas ar on ar.id = l.area_id
        left join public.pricing_photo_facts pf on pf.image_key = 'quotation-images/' || l.image_path
        where (q.status in ('sent', 'negotiating', 'confirmed', 'lost') or (q.status = 'draft' and public.pricing_quotation_answered(q.id))) and l.unit_price > 0 and not l.is_optional
          and q.id is distinct from p_exclude and public.quotation_name_words(l.name) && p_words
          and not public.pricing_used_suggestion(l.internal_note, l.unit_price)
        union all
        select c.name, t.total, coalesce(c.submitted_at, c.updated_at), 'taught', coalesce(c.moq, 1)::numeric,
               nullif(concat_ws(' x ', trim_scale(c.width_in), trim_scale(c.depth_in), trim_scale(c.height_in)), ''),
               w.material, null::text, null::text, pf.facts
        from public.pricing_training_cases c
        cross join lateral (select coalesce(sum(l.amount), 0) as total from public.pricing_training_lines l where l.case_id = c.id) t
        -- The first structure row that names a wood: the wood the case was priced in (as in pricing_training_library).
        left join lateral (select l.material from public.pricing_training_lines l
                           where l.case_id = c.id and l.kind = 'structure' and btrim(coalesce(l.material, '')) <> ''
                           order by l.position limit 1) w on true
        left join public.pricing_photo_facts pf on pf.image_key = 'pricing-training/' || c.image_path
        where c.status = 'submitted' and c.price_level = 'selling' and c.per_set is null and t.total > 0
          and public.quotation_name_words(c.name) && p_words
      ) u order by u.at desc limit 2500
    ) x), '[]'::jsonb);
end $function$;
revoke all on function public.pricing_pool(text[], uuid) from public, anon;
grant execute on function public.pricing_pool(text[], uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.pricing_all_points(p_exclude uuid)
 RETURNS TABLE(name text, w text[], p numeric, at timestamp with time zone, k text, q numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select i.product_name, public.quotation_name_words(i.product_name), i.cost_per_piece::numeric, s.approved_at, 'order', i.quantity::numeric
  from public.order_submission_items i join public.order_submissions s on s.id = i.submission_id
  where s.status = 'approved' and s.approved_at > now() - interval '3 years' and i.product_name is not null
  union all
  select l.name, public.quotation_name_words(l.name), l.unit_price::numeric, p.pi_date::timestamptz, 'order', l.qty::numeric
  from public.pricing_learning_lines l join public.pricing_learning_pis p on p.id = l.pi_id
  where not l.left_out and not p.left_out and p.pi_date > (now() - interval '3 years')::date
  union all
  select l.name, public.quotation_name_words(l.name), l.unit_price::numeric, q.updated_at,
         case q.status when 'confirmed' then 'won' when 'lost' then 'lost' else 'quote' end,
         coalesce(l.qty_fixed, l.qty_per_unit * coalesce(ar.multiplier, 1))
  from public.quotation_lines l join public.quotations q on q.id = l.quotation_id
  left join public.quotation_areas ar on ar.id = l.area_id
  where (q.status in ('sent', 'negotiating', 'confirmed', 'lost') or (q.status = 'draft' and public.pricing_quotation_answered(q.id))) and l.unit_price > 0 and not l.is_optional
    and q.id is distinct from p_exclude
    and not public.pricing_used_suggestion(l.internal_note, l.unit_price)
$function$;
revoke all on function public.pricing_all_points(uuid) from public, anon, authenticated;

-- Self-assertions, run at apply time.
do $$
begin
  if has_function_privilege('authenticated', 'public.pricing_quotation_answered(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.pricing_all_points(uuid)', 'execute')
     or has_function_privilege('anon', 'public.pricing_pool(text[], uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.pricing_pool(text[], uuid)', 'execute') then
    raise exception 'pricing: only pricing_pool may be called, and only by signed-in people';
  end if;
  if position('use_quotations' in pg_get_functiondef('public.pricing_pool(text[], uuid)'::regprocedure)) = 0 then
    raise exception 'pricing_pool: must keep the Quotations section check of 20271062000000';
  end if;
end $$;

commit;
