-- Pricing > Training, "Upload workings" (owner, 2 Dec 2026, after the mock-up he approved): our own pricing sheets are
-- uploaded, read, checked and submitted as ordinary training cases. Two things a case could not yet hold:
--   pricing_training_cases.moq        new, nullable: the smallest quantity the price is for ("MOQ 50" on the sheet)
--   pricing_training_cases.scan_path  new, nullable: the sheet itself, in a NEW PRIVATE bucket 'pricing-workings'
--                                     (a sheet shows costs; the 'pricing-training' bucket is public)
-- Re-created, each copied from its latest version with only these changes:
--   pricing_training_save(uuid, jsonb)  saves moq and scan_path; a call without those keys keeps what the case has
--   pricing_pool(text[], uuid)          a taught price now carries its minimum order as its quantity (it was always 1)
--   pricing_training_library()          sends moq, so a quotation line can say "this price is for 50 pieces or more"
--   pricing_training_get returns every column of a case, so it needs no change.
-- New: pricing_workings_can_see() and two policies: Pricing Create uploads a sheet into their own folder, whoever may open
-- Pricing reads it. Nobody updates or deletes one.
-- Existing rows are untouched (both columns start empty), so this can be applied before the code that uses it is deployed.
--
-- Rollback: restore pricing_training_save from 20270830000000, pricing_pool from 20270826000000 and
--   pricing_training_library from 20270727000000; drop the two storage policies and pricing_workings_can_see();
--   alter table public.pricing_training_cases drop column moq, drop column scan_path; (the bucket may stay, empty).

begin;

alter table public.pricing_training_cases
  add column moq integer constraint pricing_training_cases_moq_check check (moq is null or moq between 1 and 100000),
  add column scan_path text constraint pricing_training_cases_scan_path_check check (scan_path is null
    or scan_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$');

-- ── save: the same as 20270830000000, plus moq and scan_path ──
create or replace function public.pricing_training_save(p_id uuid, p_doc jsonb)
returns uuid language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_id uuid := p_id; l jsonb; n int := 0; v_level text; v_includes text[]; v_set smallint; v_moq integer; v_scan text;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_TRAINING_FORBIDDEN: you may not teach cases' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_doc->'lines', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_doc->'lines', '[]'::jsonb)) > 60 then
    raise exception 'PRICING_TRAINING_INVALID: at most 60 elements' using errcode = '22023';
  end if;
  begin
    v_level := coalesce(nullif(p_doc->>'price_level', ''), 'selling');
    v_includes := coalesce((select array_agg(distinct x order by x) from jsonb_array_elements_text(
                    case when jsonb_typeof(p_doc->'includes') = 'array' then p_doc->'includes' else '[]'::jsonb end) x), '{}');
    v_set := nullif(p_doc->>'per_set', '')::smallint;
    v_moq := nullif(p_doc->>'moq', '')::integer;
    v_scan := nullif(p_doc->>'scan_path', '');
    if v_id is null then
      insert into public.pricing_training_cases (created_by, updated_by, name, variant, width_in, depth_in, height_in, image_path, ai_reading, sold_price, notes, price_level, includes, per_set, moq, scan_path)
      values (a.p_uid, a.p_uid, btrim(coalesce(p_doc->>'name', '')), nullif(btrim(coalesce(p_doc->>'variant', '')), ''),
              nullif(p_doc->>'width_in', '')::numeric, nullif(p_doc->>'depth_in', '')::numeric, nullif(p_doc->>'height_in', '')::numeric,
              nullif(p_doc->>'image_path', ''), case when jsonb_typeof(p_doc->'ai_reading') = 'object' then p_doc->'ai_reading' end,
              nullif(p_doc->>'sold_price', '')::numeric, nullif(btrim(coalesce(p_doc->>'notes', '')), ''), v_level, v_includes, v_set, v_moq, v_scan)
      returning id into v_id;
    else
      perform 1 from public.pricing_training_cases where id = v_id for update;
      if not found then
        raise exception 'PRICING_TRAINING_NOT_FOUND: this case does not exist' using errcode = 'P0002';
      end if;
      update public.pricing_training_cases set
        name = btrim(coalesce(p_doc->>'name', '')), variant = nullif(btrim(coalesce(p_doc->>'variant', '')), ''),
        width_in = nullif(p_doc->>'width_in', '')::numeric, depth_in = nullif(p_doc->>'depth_in', '')::numeric, height_in = nullif(p_doc->>'height_in', '')::numeric,
        image_path = nullif(p_doc->>'image_path', ''),
        ai_reading = case when jsonb_typeof(p_doc->'ai_reading') = 'object' then p_doc->'ai_reading' end,
        sold_price = nullif(p_doc->>'sold_price', '')::numeric, notes = nullif(btrim(coalesce(p_doc->>'notes', '')), ''),
        price_level = v_level, includes = v_includes, per_set = v_set,
        -- A screen that does not send these two (an open tab of the old build) keeps what the case has.
        moq = case when p_doc ? 'moq' then v_moq else moq end,
        scan_path = case when p_doc ? 'scan_path' then v_scan else scan_path end,
        status = 'draft', updated_at = now(), updated_by = a.p_uid
      where id = v_id;
      delete from public.pricing_training_lines where case_id = v_id;
    end if;
    for l in select * from jsonb_array_elements(coalesce(p_doc->'lines', '[]'::jsonb)) loop
      n := n + 1;
      insert into public.pricing_training_lines (case_id, position, element, kind, material, quantity, unit, rate, amount, reasoning, from_ai, wood_amount, calc, rate_key)
      values (v_id, n, btrim(coalesce(l->>'element', '')), coalesce(nullif(l->>'kind', ''), 'material'),
              nullif(btrim(coalesce(l->>'material', '')), ''), nullif(l->>'quantity', '')::numeric, nullif(btrim(coalesce(l->>'unit', '')), ''),
              nullif(l->>'rate', '')::numeric, coalesce(nullif(l->>'amount', '')::numeric, 0),
              nullif(btrim(coalesce(l->>'reasoning', '')), ''), coalesce((l->>'from_ai')::boolean, false), nullif(l->>'wood_amount', '')::numeric,
              case when jsonb_typeof(l->'calc') = 'object' then l->'calc' end,
              nullif(btrim(coalesce(l->>'rate_key', '')), ''));
    end loop;
  exception when check_violation or numeric_value_out_of_range or string_data_right_truncation or invalid_text_representation or not_null_violation then
    raise exception 'PRICING_TRAINING_INVALID: check the case (%)', sqlerrm using errcode = '22023';
  end;
  insert into public.pricing_training_events (case_id, created_by, what, total)
  values (v_id, a.p_uid, 'saved', coalesce((select sum(amount) from public.pricing_training_lines where case_id = v_id), 0));
  return v_id;
end $$;
revoke all on function public.pricing_training_save(uuid, jsonb) from public, anon;
grant execute on function public.pricing_training_save(uuid, jsonb) to authenticated;

-- ── pool: the same as 20270826000000; only a taught price's quantity changes ──
create or replace function public.pricing_pool(p_words text[], p_exclude uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not (public.module_entry_open('quotations') or public.module_entry_open('pricing')) then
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
                    when exists (select 1 from public.quotation_price_reviews r where r.quotation_id = q.id and r.decision = 'approved')
                         and public.quotation_price_state(q.id)->>'state' = 'approved' then 'approved'
                    else 'quote' end,
               coalesce(l.qty_fixed, l.qty_per_unit * coalesce(ar.multiplier, 1)),
               l.size_text, l.material, concat_ws(' ', l.finish, l.spec), q.client_type, pf.facts
        from public.quotation_lines l join public.quotations q on q.id = l.quotation_id
        left join public.quotation_areas ar on ar.id = l.area_id
        left join public.pricing_photo_facts pf on pf.image_key = 'quotation-images/' || l.image_path
        where q.status in ('sent', 'negotiating', 'confirmed', 'lost') and l.unit_price > 0 and not l.is_optional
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
end $$;
revoke all on function public.pricing_pool(text[], uuid) from public, anon;
grant execute on function public.pricing_pool(text[], uuid) to authenticated;

-- ── library: the same as 20270727000000, plus moq on every case ──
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
          'total', t.total, 'wood', s.material, 'wood_amount', s.wood_amount,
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

-- ── the sheets: a private bucket ──
create or replace function public.pricing_workings_can_see()
returns boolean language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  perform 1 from public.pricing_training_actor();
  return true;
exception when sqlstate '42501' then
  return false;
end $$;
revoke all on function public.pricing_workings_can_see() from public, anon;
grant execute on function public.pricing_workings_can_see() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pricing-workings', 'pricing-workings', false, 8388608, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists pricing_workings_insert on storage.objects;
create policy pricing_workings_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pricing-workings' and public.pricing_training_can_upload(name));
drop policy if exists pricing_workings_select on storage.objects;
create policy pricing_workings_select on storage.objects for select to authenticated
  using (bucket_id = 'pricing-workings' and public.pricing_workings_can_see());

-- Self-assertions, run at apply time.
do $$
declare f text;
begin
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'pricing_training_cases'
      and column_name in ('moq', 'scan_path') and is_nullable = 'YES') <> 2 then
    raise exception 'pricing_training_cases: moq and scan_path must exist and be nullable';
  end if;
  if exists (select 1 from public.pricing_training_cases where moq is not null or scan_path is not null) then
    raise exception 'pricing_training_cases: every existing case must start empty';
  end if;
  if has_table_privilege('authenticated', 'public.pricing_training_cases', 'select') or has_table_privilege('anon', 'public.pricing_training_cases', 'select') then
    raise exception 'pricing_training_cases: the table must be closed';
  end if;
  foreach f in array array['pricing_training_save(uuid, jsonb)', 'pricing_pool(text[], uuid)', 'pricing_training_library()', 'pricing_workings_can_see()'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') or not has_function_privilege('authenticated', 'public.' || f, 'execute') then
      raise exception '%: open to signed-in people only', f;
    end if;
  end loop;
  if position('v_moq' in pg_get_functiondef('public.pricing_training_save(uuid, jsonb)'::regprocedure)) = 0
     or position('rate_key' in pg_get_functiondef('public.pricing_training_save(uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'pricing_training_save: must carry rate_key, moq and scan_path';
  end if;
  if position('coalesce(c.moq, 1)' in pg_get_functiondef('public.pricing_pool(text[], uuid)'::regprocedure)) = 0 then
    raise exception 'pricing_pool: a taught price must carry its minimum order';
  end if;
  if (select public from storage.buckets where id = 'pricing-workings') is distinct from false then
    raise exception 'pricing-workings: the bucket must be private';
  end if;
end $$;

commit;
