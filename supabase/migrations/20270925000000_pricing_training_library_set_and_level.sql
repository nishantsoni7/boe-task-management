-- Pricing > Training on a quotation line: the taught list now says whether a price is PER PIECE.
-- Owner, 7 Dec 2026 (piece 1 of the price-engine review). Case #2 "Set of 2 Coffee Table" is taught at
-- 17,448.75 for a PAIR (per_set = 2), and pricing_training_library() did not send per_set or price_level at
-- all, so the quotation line offered that figure as the price of ONE table with a Use button next to it.
-- pricing_pool() has always refused such a case (it requires price_level = 'selling' and per_set is null),
-- so until now the quotation screen was more trusting than the engine that learns from it.
--
-- WHAT CHANGES: pricing_training_library() is re-created with two more keys on every case:
--   per_set      smallint or null  -- the price is for this many pieces together (2..50); null = one piece
--   price_level  text              -- 'cost' | 'selling' | 'mrp' | 'last_negotiable'
-- Nothing else about the function changes: the same gate (Quotations OR Pricing open), the same
-- submitted-only filter, the same `parts` for everyone and `lines` for Pricing people only.
--
-- The screen then refuses to offer Use on a case that is not a per-piece selling price and says why
-- (src/lib/pricing/training/match.ts notPerPiece, src/components/pricing/training/TaughtPrice.tsx).
--
-- NO table, column, row, policy or grant is changed: this migration replaces one function body, so it
-- needs no backup and cannot alter a price. Running it twice is harmless.
--
-- TO ROLL BACK: re-run the pricing_training_library() block of
-- supabase/migrations/20270922000000_pricing_training_merge.sql (identical but for the two new keys).

begin;

create or replace function public.pricing_training_library()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid(); v_admin boolean; v_sees boolean;
begin
  if v_uid is not null then
    select (u.role = 'admin') into v_admin from public.users u
    where u.id = v_uid and u.is_active and not coalesce(u.is_deleted, false);
  end if;
  if v_admin is null or not (public.module_entry_open('quotations') or public.module_entry_open('pricing')) then
    raise exception 'PRICING_FORBIDDEN: neither Quotations nor Pricing is open to you' using errcode = '42501';
  end if;
  v_sees := public.module_entry_open('pricing') and (v_admin or public.resolve_permission(v_uid, 'pricing', 'view'));

  return jsonb_build_object(
    'woods', coalesce((select jsonb_agg(w.name order by lower(w.name)) from public.pricing_woods w), '[]'::jsonb),
    'cases', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', c.id, 'case_no', c.case_no, 'name', c.name, 'variant', c.variant, 'image_path', c.image_path, 'moq', c.moq,
          -- Is this figure the price of ONE piece? per_set says how many pieces it covers (null = one), and
          -- price_level says whether it is a selling price at all. The screen will not offer Use otherwise.
          'per_set', c.per_set, 'price_level', c.price_level,
          'total', t.total, 'wood', s.material, 'wood_amount', s.wood_amount,
          -- The entries merged into this one: a quotation line that picked one of them follows this case.
          'merged_nos', coalesce((select jsonb_agg(m.case_no order by m.case_no) from public.pricing_training_cases m where m.merged_into = c.id), '[]'::jsonb),
          'in_wood', coalesce((
            select jsonb_object_agg(lower(btrim(w.name)), round(t.total - s.wood_amount + s.wood_amount * w.rate / own.rate))
            from public.pricing_woods own, public.pricing_woods w
            where lower(btrim(own.name)) = lower(btrim(s.material)) and own.rate is not null and s.wood_amount is not null
              and w.rate is not null and w.id <> own.id), '{}'::jsonb))
        -- The elements a line may leave out or borrow: never the structure, overhead or margin. Their amounts go to
        -- everyone who can quote, because leaving one out changes the price by exactly that amount anyway.
        || jsonb_build_object('parts', coalesce((
             select jsonb_agg(jsonb_build_object('element', l.element, 'kind', l.kind, 'amount', l.amount) order by l.position)
             from public.pricing_training_lines l where l.case_id = c.id and l.kind in ('material', 'labour', 'other')), '[]'::jsonb))
        || case when v_sees then jsonb_build_object('lines', (
             select jsonb_agg(jsonb_build_object('element', l.element, 'kind', l.kind, 'amount', l.amount, 'material', l.material) order by l.position)
             from public.pricing_training_lines l where l.case_id = c.id)) else '{}'::jsonb end
        order by c.case_no desc)
      from public.pricing_training_cases c
      cross join lateral (select coalesce(sum(l.amount), 0) as total from public.pricing_training_lines l where l.case_id = c.id) t
      -- The first structure row that names a wood: that is the wood the case was priced in.
      left join lateral (select l.material, l.wood_amount from public.pricing_training_lines l
                         where l.case_id = c.id and l.kind = 'structure' and btrim(coalesce(l.material, '')) <> ''
                         order by l.position limit 1) s on true
      where c.status = 'submitted'), '[]'::jsonb));
end $$;
revoke all on function public.pricing_training_library() from public, anon;
grant execute on function public.pricing_training_library() to authenticated;

-- ── this migration checks itself ──
do $$
declare d text := pg_get_functiondef('public.pricing_training_library()'::regprocedure);
begin
  if position('''per_set'', c.per_set' in d) = 0 or position('''price_level'', c.price_level' in d) = 0 then
    raise exception 'pricing_training_library: must send per_set and price_level on every case';
  end if;
  -- what 20270922000000 put there must still be there
  if position('merged_nos' in d) = 0 or position('c.status = ''submitted''' in d) = 0
     or position('module_entry_open(''quotations'')' in d) = 0 or position('v_sees' in d) = 0 then
    raise exception 'pricing_training_library: lost merged_nos, the submitted-only filter, its gate or the lines guard';
  end if;
  if exists (select 1 from information_schema.role_routine_grants
             where routine_schema = 'public' and routine_name = 'pricing_training_library' and grantee in ('anon', 'public')) then
    raise exception 'pricing_training_library: must not be granted to anon or public';
  end if;
end $$;

commit;
