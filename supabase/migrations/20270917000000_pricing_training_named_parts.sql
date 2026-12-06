-- Pricing > Training: named parts and the kind of product (owner, 6 Dec 2026: "some chairs have cane at the back but there
-- is no option to add cane as material and its price is calculated on square feet basis ... wood and metal finish should be
-- separate options"). In the 21 cases taught so far cane was typed six different ways and finish three, and every case still
-- carries the first default kind, so nothing could tell two cane chairs from a table.
--
--   pricing_training_lines.part   what a row IS, apart from how it is added up (kind): 'cane', 'wood_finish', 'metal_finish',
--                                 or 'none' (a person looked and it is none of these). Null: nobody has said.
--   calc type 'panel'             a flat panel by its area: width x height in inches (or the square feet typed), plus wastage,
--                                 x a rate per sq ft. The row may follow the Rates entry 'cane' (rate_key), like a plain row.
--   calc type 'seat'              ALSO allowed now: the "Number of seats" calculator went live on 6 Dec 2026 without this check
--                                 being widened, so a row worked out by seats could not be saved. No such row exists yet.
--   pricing_training_cases.family now saved by pricing_training_save when the screen sends it (a product type from
--                                 src/lib/pricing/features.ts, or 'other'). The old default 'wooden_chair' on every existing
--                                 case means "not chosen yet"; no existing case is changed here.
--   pricing_part_rates            one new entry, 'metal_finish', with NO rate: the owner types it on the Rates page.
--   pricing_training_tag(uuid, text, jsonb)  sets a case's kind and its rows' parts WITHOUT making the case a draft: a label
--                                 changes no price, so a submitted case keeps counting. Used by the "check the old cases" list.
--   pricing_training_parts_review()  every case with its rows, for that list.
--
-- No existing row or price is changed by this migration: it adds one nullable column, widens one check, adds one rate
-- with no value and replaces one function.
--
-- Rollback: drop function public.pricing_training_tag(uuid, text, jsonb), public.pricing_training_parts_review();
--   restore pricing_training_save from 20270916000000; delete from public.pricing_part_rates where key = 'metal_finish';
--   restore the calc check of 20270823000000 (only when no row has a 'seat' or 'panel' calc);
--   alter table public.pricing_training_lines drop column part;

begin;

alter table public.pricing_training_lines
  add column part text
    constraint pricing_training_lines_part_check check (part is null or part in ('cane', 'wood_finish', 'metal_finish', 'none'));

alter table public.pricing_training_lines drop constraint pricing_training_lines_calc_check;
alter table public.pricing_training_lines
  add constraint pricing_training_lines_calc_check check (calc is null or (
    jsonb_typeof(calc) = 'object'
    and calc->>'type' in ('wood', 'metal', 'area', 'seat', 'panel', 'percent')
    and octet_length(calc::text) <= 24000
    and (jsonb_typeof(calc->'parts') is distinct from 'array' or jsonb_array_length(calc->'parts') <= 40)));

-- Metal finish gets its own place in Rates, beside Polish. No rate: it is the owner's to enter.
insert into public.pricing_part_rates (key, name, detail, unit, grp, position, seeded, rate)
values ('metal_finish', 'Metal finish', 'powder coating or plating', 'each', 'parts', 55, true, null)
on conflict (key) do nothing;

-- ── save: the same as 20270916000000, plus the case's kind (family) and each row's part ──
create or replace function public.pricing_training_save(p_id uuid, p_doc jsonb)
returns uuid language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_id uuid := p_id; l jsonb; n int := 0; v_level text; v_includes text[]; v_set smallint; v_moq integer; v_scan text; v_photos jsonb; v_note text; v_family text;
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
    -- Each photo keeps only its path and an optional short caption; a blank or over-long path is dropped, at most 6 kept.
    v_photos := coalesce((
      select jsonb_agg(jsonb_build_object('path', y.path, 'caption', y.caption) order by y.ord)
      from (
        select (x->>'path') as path, nullif(left(btrim(coalesce(x->>'caption', '')), 80), '') as caption, ord
        from jsonb_array_elements(case when jsonb_typeof(p_doc->'photos') = 'array' then p_doc->'photos' else '[]'::jsonb end) with ordinality as t(x, ord)
        where char_length(coalesce(x->>'path', '')) between 1 and 200
        order by ord
        limit 6
      ) y
    ), '[]'::jsonb);
    v_note := nullif(left(btrim(coalesce(p_doc->>'price_note', '')), 2000), '');
    -- Not chosen is kept as the column's old default, so the column stays not null.
    v_family := coalesce(nullif(btrim(coalesce(p_doc->>'family', '')), ''), 'wooden_chair');
    if v_id is null then
      insert into public.pricing_training_cases (created_by, updated_by, name, variant, width_in, depth_in, height_in, image_path, ai_reading, sold_price, notes, price_level, includes, per_set, moq, scan_path, photos, price_note, family)
      values (a.p_uid, a.p_uid, btrim(coalesce(p_doc->>'name', '')), nullif(btrim(coalesce(p_doc->>'variant', '')), ''),
              nullif(p_doc->>'width_in', '')::numeric, nullif(p_doc->>'depth_in', '')::numeric, nullif(p_doc->>'height_in', '')::numeric,
              nullif(p_doc->>'image_path', ''), case when jsonb_typeof(p_doc->'ai_reading') = 'object' then p_doc->'ai_reading' end,
              nullif(p_doc->>'sold_price', '')::numeric, nullif(btrim(coalesce(p_doc->>'notes', '')), ''), v_level, v_includes, v_set, v_moq, v_scan, v_photos, v_note, v_family)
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
        -- A screen that does not send these (an open tab of an older build) keeps what the case has.
        moq = case when p_doc ? 'moq' then v_moq else moq end,
        scan_path = case when p_doc ? 'scan_path' then v_scan else scan_path end,
        photos = case when p_doc ? 'photos' then v_photos else photos end,
        price_note = case when p_doc ? 'price_note' then v_note else price_note end,
        family = case when p_doc ? 'family' then v_family else family end,
        status = 'draft', updated_at = now(), updated_by = a.p_uid
      where id = v_id;
      delete from public.pricing_training_lines where case_id = v_id;
    end if;
    for l in select * from jsonb_array_elements(coalesce(p_doc->'lines', '[]'::jsonb)) loop
      n := n + 1;
      insert into public.pricing_training_lines (case_id, position, element, kind, material, quantity, unit, rate, amount, reasoning, from_ai, wood_amount, calc, rate_key, part)
      values (v_id, n, btrim(coalesce(l->>'element', '')), coalesce(nullif(l->>'kind', ''), 'material'),
              nullif(btrim(coalesce(l->>'material', '')), ''), nullif(l->>'quantity', '')::numeric, nullif(btrim(coalesce(l->>'unit', '')), ''),
              nullif(l->>'rate', '')::numeric, coalesce(nullif(l->>'amount', '')::numeric, 0),
              nullif(btrim(coalesce(l->>'reasoning', '')), ''), coalesce((l->>'from_ai')::boolean, false), nullif(l->>'wood_amount', '')::numeric,
              case when jsonb_typeof(l->'calc') = 'object' then l->'calc' end,
              nullif(btrim(coalesce(l->>'rate_key', '')), ''),
              nullif(l->>'part', ''));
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

-- ── tag: a case's kind and its rows' parts, and nothing else ──
-- p_family null leaves the kind as it is. p_parts is {"<row position>": "<part>"}; a blank part clears the row's.
-- The case's status, its amounts, its updated_at and its history are untouched: a label is not a price.
create or replace function public.pricing_training_tag(p_id uuid, p_family text, p_parts jsonb)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; k text; v text;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_TRAINING_FORBIDDEN: you may not teach cases' using errcode = '42501';
  end if;
  perform 1 from public.pricing_training_cases where id = p_id for update;
  if not found then
    raise exception 'PRICING_TRAINING_NOT_FOUND: this case does not exist' using errcode = 'P0002';
  end if;
  begin
    if nullif(btrim(coalesce(p_family, '')), '') is not null then
      update public.pricing_training_cases set family = btrim(p_family) where id = p_id;
    end if;
    if jsonb_typeof(p_parts) = 'object' then
      for k, v in select * from jsonb_each_text(p_parts) loop
        update public.pricing_training_lines set part = nullif(v, '') where case_id = p_id and position = k::int;
      end loop;
    end if;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'PRICING_TRAINING_INVALID: check the kind and the parts (%)', sqlerrm using errcode = '22023';
  end;
end $$;
revoke all on function public.pricing_training_tag(uuid, text, jsonb) from public, anon;
grant execute on function public.pricing_training_tag(uuid, text, jsonb) to authenticated;

-- ── the list to check: every case with its rows (the screen decides which rows look like a named part) ──
create or replace function public.pricing_training_parts_review()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.case_no) from (
      select c.id, c.case_no, c.name, c.status, c.family, c.image_path,
             coalesce((select jsonb_agg(jsonb_build_object('position', l.position, 'element', l.element, 'material', l.material,
                         'quantity', l.quantity, 'unit', l.unit, 'rate', l.rate, 'amount', l.amount, 'part', l.part) order by l.position)
                       from public.pricing_training_lines l where l.case_id = c.id), '[]'::jsonb) as lines
      from public.pricing_training_cases c
      order by c.case_no
      limit 500
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_parts_review() from public, anon;
grant execute on function public.pricing_training_parts_review() to authenticated;

-- ── self-assertion ──
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'pricing_training_lines' and column_name = 'part') then
    raise exception 'pricing_training_lines.part is missing';
  end if;
  if position('panel' in pg_get_constraintdef((select oid from pg_constraint where conname = 'pricing_training_lines_calc_check'))) = 0
     or position('seat' in pg_get_constraintdef((select oid from pg_constraint where conname = 'pricing_training_lines_calc_check'))) = 0 then
    raise exception 'pricing_training_lines_calc_check: must allow seat and panel';
  end if;
  if position('v_family' in pg_get_functiondef('public.pricing_training_save(uuid, jsonb)'::regprocedure)) = 0
     or position('l->>''part''' in pg_get_functiondef('public.pricing_training_save(uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'pricing_training_save: must carry family and part';
  end if;
  if not exists (select 1 from public.pricing_part_rates where key = 'metal_finish') then
    raise exception 'pricing_part_rates: metal_finish is missing';
  end if;
  if (select count(*) from public.pricing_training_lines where part is not null) <> 0 then
    raise exception 'no existing row may be given a part by this migration';
  end if;
end $$;

commit;
