-- Pricing > Training: a case can carry one overall note on how its price was arrived at (owner, 6 Dec 2026: "there
-- should be an option to comment that how did i came to this price"). Separate from each row's own "How you worked
-- this out" (pricing_training_lines.reasoning), which already exists: this is the whole case's story in one place,
-- for whoever teaches or checks a similar product later. It is a record read by a person, the same as the "Anything
-- else" field next to it; it does not by itself change what the price model learns (that already happens from every
-- submitted case's rows and numbers, whatever this note says).
--
-- pricing_training_save(uuid, jsonb) now also saves price_note; a call that does not send the key keeps what the
-- case has, the same rule as moq, scan_path and photos (20270906000000, 20270915000000). pricing_training_get needs
-- no change: it already returns to_jsonb(the case row), which now includes price_note.
--
-- Rollback: restore pricing_training_save from 20270915000000;
--   alter table public.pricing_training_cases drop column price_note;

begin;

alter table public.pricing_training_cases
  add column price_note text
    constraint pricing_training_cases_price_note_check check (char_length(price_note) <= 2000);

-- ── save: the same as 20270915000000, plus price_note ──
create or replace function public.pricing_training_save(p_id uuid, p_doc jsonb)
returns uuid language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_id uuid := p_id; l jsonb; n int := 0; v_level text; v_includes text[]; v_set smallint; v_moq integer; v_scan text; v_photos jsonb; v_note text;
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
    if v_id is null then
      insert into public.pricing_training_cases (created_by, updated_by, name, variant, width_in, depth_in, height_in, image_path, ai_reading, sold_price, notes, price_level, includes, per_set, moq, scan_path, photos, price_note)
      values (a.p_uid, a.p_uid, btrim(coalesce(p_doc->>'name', '')), nullif(btrim(coalesce(p_doc->>'variant', '')), ''),
              nullif(p_doc->>'width_in', '')::numeric, nullif(p_doc->>'depth_in', '')::numeric, nullif(p_doc->>'height_in', '')::numeric,
              nullif(p_doc->>'image_path', ''), case when jsonb_typeof(p_doc->'ai_reading') = 'object' then p_doc->'ai_reading' end,
              nullif(p_doc->>'sold_price', '')::numeric, nullif(btrim(coalesce(p_doc->>'notes', '')), ''), v_level, v_includes, v_set, v_moq, v_scan, v_photos, v_note)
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

-- ── self-assertion: the column exists and the save function actually carries it ──
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'pricing_training_cases' and column_name = 'price_note') then
    raise exception 'pricing_training_cases.price_note is missing';
  end if;
  if position('v_note' in pg_get_functiondef('public.pricing_training_save(uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'pricing_training_save: must carry price_note';
  end if;
end $$;

commit;
