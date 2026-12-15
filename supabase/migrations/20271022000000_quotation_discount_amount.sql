-- A quotation's discount typed as a ₹ amount, not only as a % (owner, 15 Dec 2026: "there should be an option to add number in discount
-- also. Either percentage or number"; approved a mockup with "Yes, build both").
--
-- 1. quotations.discount_amount (bigint, whole rupees, >= 0, or NULL). NULL = the discount is discount_pct, as before; a number = the discount
--    is that amount (never more than the products), and discount_pct holds the share it comes to (2 places, sent by the builder) so the
--    reports' discount buckets keep working. Every existing quotation stays NULL: nothing changes for them.
-- 2. quotation_save (from 20270819000000) writes discount_amount when the document carries the key; a document without it (an older open
--    tab) keeps what is stored. Nothing else in it changes.
-- 3. quotation_value_before_gst (from 20270614000000): the discount is least(amount, products) when an amount is set. Same rounding as math.ts.
-- 4. quotation_price_fingerprint (from 20270617000000): the amount is appended only when set, so every existing fingerprint (and approval)
--    stays the same.
-- 5. quotation_price_check (from 20270617000000): a ₹ discount is checked against the % limit as its share of the products, worked out here.
-- 6. quotation_client_doc (from 20271006000000) carries discount_amount when set (inside its jsonb_strip_nulls part, so the copy of every
--    quotation without one is byte for byte as before), so the client link, the print and new versions show the amount. Versions frozen
--    before this have none: they stay a % discount.
-- quotation_get needs no change (to_jsonb of the row). quotation_report keeps bucketing by discount_pct (the share, see 1).
-- Adds a column (no data changed): take a backup before applying.
--
-- Rollback: re-create the five functions from the migrations named above; alter table public.quotations drop column discount_amount.

begin;

alter table public.quotations add column if not exists discount_amount bigint;
alter table public.quotations drop constraint if exists quotations_discount_amount_check;
alter table public.quotations add constraint quotations_discount_amount_check check (discount_amount is null or discount_amount >= 0);

create or replace function public.quotation_save(p_id uuid, p_doc jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  a record; q public.quotations; h jsonb := coalesce(p_doc->'header', '{}'::jsonb);
  v jsonb; ord bigint; v_area uuid; keys jsonb := '{}'::jsonb; n_areas int := 0; n_lines int := 0;
  old_refs jsonb; old_choices jsonb; old_costing jsonb;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_id for update;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501'; end if;
  if q.status in ('confirmed', 'lost', 'archived') then
    raise exception 'QUOTATION_LOCKED: a % quotation cannot be changed; reopen it first', q.status using errcode = '22023';
  end if;
  if p_doc ? 'expected_updated_at' and q.updated_at <> (p_doc->>'expected_updated_at')::timestamptz then
    raise exception 'QUOTATION_STALE: this quotation was saved by somebody else after you opened it' using errcode = '40001';
  end if;
  if jsonb_typeof(coalesce(p_doc->'areas', '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_doc->'lines', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_doc->'areas', '[]'::jsonb)) > 40 or jsonb_array_length(coalesce(p_doc->'lines', '[]'::jsonb)) > 600 then
    raise exception 'QUOTATION_INVALID: at most 40 room types and 600 lines' using errcode = '22023';
  end if;

  update public.quotations set
    client_name    = btrim(coalesce(h->>'client_name', client_name)),
    project_name   = nullif(btrim(h->>'project_name'), ''),
    contact_name   = nullif(btrim(h->>'contact_name'), ''),
    contact_phone  = nullif(btrim(h->>'contact_phone'), ''),
    contact_role   = nullif(btrim(h->>'contact_role'), ''),
    client_email   = case when h ? 'client_email' then nullif(btrim(h->>'client_email'), '') else client_email end,
    company_name   = case when h ? 'company_name' then nullif(btrim(h->>'company_name'), '') else company_name end,
    client_gstin   = case when h ? 'client_gstin' then nullif(upper(btrim(h->>'client_gstin')), '') else client_gstin end,
    dimension_unit = coalesce(nullif(h->>'dimension_unit', ''), dimension_unit),
    project_type   = case when h ? 'project_type' then nullif(h->>'project_type', '') else project_type end,
    seats          = case when h ? 'seats' then nullif(h->>'seats', '')::int else seats end,
    lead_time_weeks  = case when h ? 'lead_time_weeks' then nullif(h->>'lead_time_weeks', '')::smallint else lead_time_weeks end,
    lead_time_reason = case when h ? 'lead_time_reason' then nullif(btrim(h->>'lead_time_reason'), '') else lead_time_reason end,
    client_type    = nullif(h->>'client_type', ''),
    supply_state   = nullif(btrim(h->>'supply_state'), ''),
    delivery_city  = case when h ? 'delivery_city' then nullif(btrim(h->>'delivery_city'), '') else delivery_city end,
    gst_mode       = coalesce(nullif(h->>'gst_mode', ''), gst_mode),
    discount_pct   = coalesce((h->>'discount_pct')::numeric, 0),
    discount_amount = case when h ? 'discount_amount' then nullif(h->>'discount_amount', '')::bigint else discount_amount end,
    fabric_amount  = coalesce((h->>'fabric_amount')::bigint, 0),
    packing_amount = coalesce((h->>'packing_amount')::bigint, 0),
    transport_note = nullif(btrim(h->>'transport_note'), ''),
    valid_days     = coalesce((h->>'valid_days')::int, valid_days),
    notes          = nullif(btrim(h->>'notes'), ''),
    internal_notes = nullif(btrim(h->>'internal_notes'), '')
  where id = p_id
  returning * into q;

  -- What each line had, by position and name, for a line sent without reference_images (an old browser tab).
  select coalesce(jsonb_object_agg(l.position::text || '|' || l.name, l.reference_images), '{}'::jsonb) into old_refs
    from public.quotation_lines l where l.quotation_id = p_id and l.reference_images <> '[]'::jsonb;

  -- Likewise for the client's choices (20270808000000).
  select coalesce(jsonb_object_agg(l.position::text || '|' || l.name, l.client_choices), '{}'::jsonb) into old_choices
    from public.quotation_lines l where l.quotation_id = p_id and l.client_choices <> '{}'::jsonb;

  -- And for the costing (20270819000000): fabric metres and rate, packing type and price per piece.
  select coalesce(jsonb_object_agg(l.position::text || '|' || l.name, l.costing), '{}'::jsonb) into old_costing
    from public.quotation_lines l where l.quotation_id = p_id and l.costing <> '{}'::jsonb;

  delete from public.quotation_lines where quotation_id = p_id;
  delete from public.quotation_areas where quotation_id = p_id;

  for v, ord in select t.v, t.ord from jsonb_array_elements(coalesce(p_doc->'areas', '[]'::jsonb)) with ordinality as t(v, ord) loop
    insert into public.quotation_areas (quotation_id, position, name, style, multiplier, unit_label)
    values (p_id, ord - 1, btrim(v->>'name'), nullif(btrim(v->>'style'), ''), coalesce((v->>'multiplier')::int, 1),
            coalesce(nullif(btrim(v->>'unit_label'), ''), 'rooms'))
    returning id into v_area;
    if coalesce(v->>'key', '') <> '' then keys := keys || jsonb_build_object(v->>'key', v_area); end if;
    n_areas := n_areas + 1;
  end loop;

  for v, ord in select t.v, t.ord from jsonb_array_elements(coalesce(p_doc->'lines', '[]'::jsonb)) with ordinality as t(v, ord) loop
    v_area := null;
    if coalesce(v->>'area_key', '') <> '' then
      if not keys ? (v->>'area_key') then raise exception 'QUOTATION_INVALID: a line names a room type that is not in the quotation' using errcode = '22023'; end if;
      v_area := (keys->>(v->>'area_key'))::uuid;
    end if;
    insert into public.quotation_lines (quotation_id, area_id, position, name, size_text, spec, material, finish, category,
      qty_per_unit, qty_fixed, unit_price, tax_rate, image_path, is_optional, client_note, internal_note, reference_images, client_choices, costing)
    values (p_id, v_area, ord - 1, btrim(v->>'name'), nullif(btrim(v->>'size_text'), ''), nullif(btrim(v->>'spec'), ''),
      nullif(btrim(v->>'material'), ''), nullif(btrim(v->>'finish'), ''), nullif(btrim(v->>'category'), ''),
      (v->>'qty_per_unit')::numeric, (v->>'qty_fixed')::numeric, (v->>'unit_price')::bigint,
      coalesce((v->>'tax_rate')::numeric, 18), nullif(v->>'image_path', ''), coalesce((v->>'is_optional')::boolean, false),
      nullif(btrim(v->>'client_note'), ''), nullif(btrim(v->>'internal_note'), ''),
      case when v ? 'reference_images' then coalesce(nullif(v->'reference_images', 'null'::jsonb), '[]'::jsonb)
           else coalesce(old_refs->((ord - 1)::text || '|' || btrim(v->>'name')), '[]'::jsonb) end,
      case when v ? 'client_choices' then coalesce(nullif(v->'client_choices', 'null'::jsonb), '{}'::jsonb)
           else coalesce(old_choices->((ord - 1)::text || '|' || btrim(v->>'name')), '{}'::jsonb) end,
      case when v ? 'costing' then coalesce(nullif(v->'costing', 'null'::jsonb), '{}'::jsonb)
           else coalesce(old_costing->((ord - 1)::text || '|' || btrim(v->>'name')), '{}'::jsonb) end);
    n_lines := n_lines + 1;
  end loop;

  insert into public.quotation_events (quotation_id, actor_id, kind, detail)
  values (p_id, a.p_uid, 'saved', jsonb_build_object('areas', n_areas, 'lines', n_lines, 'value_before_gst', public.quotation_value_before_gst(p_id)));
  return jsonb_build_object('updated_at', q.updated_at, 'value_before_gst', public.quotation_value_before_gst(p_id));
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format then
    raise exception 'QUOTATION_INVALID: %', sqlerrm using errcode = '22023';
end $$;
revoke all on function public.quotation_save(uuid, jsonb) from public, anon;
grant execute on function public.quotation_save(uuid, jsonb) to authenticated;

create or replace function public.quotation_value_before_gst(p_id uuid)
returns bigint language sql stable set search_path = public, pg_temp
as $$
  with s as (
    select coalesce(sum(round(coalesce(l.qty_fixed, l.qty_per_unit * coalesce(a.multiplier, 1)) * coalesce(l.unit_price, 0))), 0) as sub
    from public.quotation_lines l
    left join public.quotation_areas a on a.id = l.area_id
    where l.quotation_id = p_id and not l.is_optional
  )
  select (s.sub - case when q.discount_amount is not null then least(q.discount_amount, s.sub) else round(s.sub * q.discount_pct / 100) end
          + q.fabric_amount + q.packing_amount)::bigint
  from s, public.quotations q where q.id = p_id
$$;
revoke all on function public.quotation_value_before_gst(uuid) from public, anon, authenticated;

create or replace function public.quotation_price_fingerprint(p_id uuid)
returns text language sql stable security definer set search_path = public, pg_temp
as $$
  select md5(coalesce((select q.discount_pct::text || '|' || q.fabric_amount || '|' || q.packing_amount || coalesce('|rs' || q.discount_amount, '') from public.quotations q where q.id = p_id), '')
    || '#' || coalesce((select string_agg(concat_ws('|', l.name, l.unit_price, l.qty_per_unit, l.qty_fixed, l.is_optional, ar.multiplier), '~' order by l.position)
                        from public.quotation_lines l left join public.quotation_areas ar on ar.id = l.area_id
                        where l.quotation_id = p_id), ''))
$$;
revoke all on function public.quotation_price_fingerprint(uuid) from public, anon, authenticated;

create or replace function public.quotation_price_check(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare st public.quotation_price_settings; q public.quotations; v_reasons jsonb := '[]'::jsonb; v_pct numeric; v_sub numeric;
begin
  select * into st from public.quotation_price_settings where id;
  select * into q from public.quotations where id = p_id;
  if q.id is null then return jsonb_build_object('needed', false, 'reasons', '[]'::jsonb); end if;
  -- a ₹ discount is checked as its share of the products, worked out here (never the % the browser sends with it)
  v_pct := q.discount_pct;
  if q.discount_amount is not null then
    select coalesce(sum(round(coalesce(l.qty_fixed, l.qty_per_unit * coalesce(ar.multiplier, 1)) * coalesce(l.unit_price, 0))), 0) into v_sub
    from public.quotation_lines l left join public.quotation_areas ar on ar.id = l.area_id
    where l.quotation_id = p_id and not l.is_optional;
    v_pct := case when v_sub > 0 then round(least(q.discount_amount, v_sub) * 100.0 / v_sub, 2) else 0 end;
  end if;
  if st.max_discount_pct is not null and v_pct > st.max_discount_pct then
    v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('kind', 'discount', 'pct', v_pct, 'limit', st.max_discount_pct));
  end if;
  if st.min_price_pct is not null then
    v_reasons := v_reasons || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'below', 'line', l.name, 'price', l.unit_price, 'last', (h.ordered->>'last')::numeric,
               'pct', round(l.unit_price * 100.0 / (h.ordered->>'last')::numeric, 1), 'limit', st.min_price_pct) order by l.position)
      from public.quotation_lines l
      join public.quotation_price_history((select array_agg(x.name) from public.quotation_lines x where x.quotation_id = p_id and not x.is_optional), p_id) h
        on h.name = l.name
      where l.quotation_id = p_id and not l.is_optional and l.unit_price > 0 and h.ordered is not null
        and l.unit_price < (h.ordered->>'last')::numeric * st.min_price_pct / 100), '[]'::jsonb);
  end if;
  return jsonb_build_object('needed', jsonb_array_length(v_reasons) > 0, 'reasons', v_reasons);
end $$;
revoke all on function public.quotation_price_check(uuid) from public, anon, authenticated;

create or replace function public.quotation_client_doc(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'client_name', q.client_name, 'project_name', q.project_name, 'contact_name', q.contact_name, 'gst_mode', q.gst_mode,
    'discount_pct', q.discount_pct, 'fabric_amount', q.fabric_amount, 'packing_amount', q.packing_amount,
    'transport_note', q.transport_note, 'valid_days', q.valid_days, 'notes', q.notes,
    'price_note', coalesce(q.price_note, public.quotation_price_note_default()),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'style', x.style, 'multiplier', x.multiplier, 'unit_label', x.unit_label) order by x.position)
                       from public.quotation_areas x where x.quotation_id = q.id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('area_id', l.area_id, 'name', l.name, 'size_text', l.size_text, 'spec', l.spec,
                         'material', l.material, 'finish', l.finish, 'qty_per_unit', l.qty_per_unit, 'qty_fixed', l.qty_fixed,
                         'unit_price', l.unit_price, 'tax_rate', l.tax_rate, 'image_path', l.image_path, 'is_optional', l.is_optional,
                         'client_note', l.client_note)
                       || case when l.client_choices <> '{}'::jsonb
                               then jsonb_build_object('client_choices', (select jsonb_object_agg(e.k, e.v - 'note') from jsonb_each(l.client_choices) e(k, v)))
                               else '{}'::jsonb end
                       || case when l.costing <> '{}'::jsonb and public.quotation_costing_view(l.client_choices, l.costing) is not null
                               then jsonb_build_object('costing_view', public.quotation_costing_view(l.client_choices, l.costing))
                               else '{}'::jsonb end
                       order by l.position)
                       from public.quotation_lines l where l.quotation_id = q.id), '[]'::jsonb))
    || jsonb_strip_nulls(jsonb_build_object('company_name', q.company_name, 'client_gstin', q.client_gstin,
                                             'dimension_unit', case when q.dimension_unit <> 'in' then q.dimension_unit end,
                                             'project_type', q.project_type, 'seats', q.seats, 'lead_time_weeks', q.lead_time_weeks,
                                             'discount_amount', q.discount_amount))
  from public.quotations q where q.id = p_id
$$;
revoke all on function public.quotation_client_doc(uuid) from public, anon, authenticated;


-- Self-check: the column, who may run each function, and that each restated function carries the amount.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quotations' and column_name = 'discount_amount') then
    raise exception 'quotations.discount_amount is missing';
  end if;
  if has_function_privilege('anon', 'public.quotation_save(uuid, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_save(uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_value_before_gst(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_price_fingerprint(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_price_check(uuid)', 'execute')
     or has_function_privilege('anon', 'public.quotation_client_doc(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_client_doc(uuid)', 'execute') then
    raise exception 'a quotation function is open to the wrong role';
  end if;
  if position('discount_amount' in pg_get_functiondef('public.quotation_save(uuid, jsonb)'::regprocedure)) = 0
     or position('discount_amount' in pg_get_functiondef('public.quotation_value_before_gst(uuid)'::regprocedure)) = 0
     or position('discount_amount' in pg_get_functiondef('public.quotation_price_fingerprint(uuid)'::regprocedure)) = 0
     or position('discount_amount' in pg_get_functiondef('public.quotation_price_check(uuid)'::regprocedure)) = 0
     or position('discount_amount' in pg_get_functiondef('public.quotation_client_doc(uuid)'::regprocedure)) = 0 then
    raise exception 'a restated function does not carry discount_amount';
  end if;
end $$;

commit;
