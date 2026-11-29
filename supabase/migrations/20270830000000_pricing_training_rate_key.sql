-- Pricing > Training: a row of a taught case can FOLLOW an entry of Pricing > Rates (owner, 29 Nov 2026, after the mock-up he
-- approved: "the quotation taught-price box should follow today's rate", and a taught case must be re-priced when a rate changes).
-- A row that follows Rates remembers WHICH rate it follows (`rate_key`: struct_le40, cane, polish, oh, mg ... the keys of
-- pricing_part_rates). Today the row only holds the number that was typed, so nobody can tell which cane rate a case used.
--
-- Changes ONE column and ONE function:
--   pricing_training_lines.rate_key  new, nullable text (a lower-case key); every existing row stays null = follows nothing
--   pricing_training_save(uuid, jsonb)  re-created: the same as 20270823000000, plus rate_key on each line
-- There is no foreign key on purpose: a Rates entry may be removed later, and a row whose key no longer exists simply follows
-- nothing. pricing_training_get returns every column of a line, so it needs no change. Old code that sends no rate_key keeps
-- working (the key is then null), so this can be applied before the code that uses it is deployed.
--
-- Rollback: alter table public.pricing_training_lines drop column rate_key; and restore pricing_training_save from
--   20270823000000_pricing_calculators.sql.

begin;

alter table public.pricing_training_lines
  add column rate_key text constraint pricing_training_lines_rate_key_check check (rate_key is null or rate_key ~ '^[a-z][a-z0-9_]{1,59}$');

-- ── save: the same as 20270823000000, plus rate_key on each line ──
create or replace function public.pricing_training_save(p_id uuid, p_doc jsonb)
returns uuid language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_id uuid := p_id; l jsonb; n int := 0; v_level text; v_includes text[]; v_set smallint;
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
    if v_id is null then
      insert into public.pricing_training_cases (created_by, updated_by, name, variant, width_in, depth_in, height_in, image_path, ai_reading, sold_price, notes, price_level, includes, per_set)
      values (a.p_uid, a.p_uid, btrim(coalesce(p_doc->>'name', '')), nullif(btrim(coalesce(p_doc->>'variant', '')), ''),
              nullif(p_doc->>'width_in', '')::numeric, nullif(p_doc->>'depth_in', '')::numeric, nullif(p_doc->>'height_in', '')::numeric,
              nullif(p_doc->>'image_path', ''), case when jsonb_typeof(p_doc->'ai_reading') = 'object' then p_doc->'ai_reading' end,
              nullif(p_doc->>'sold_price', '')::numeric, nullif(btrim(coalesce(p_doc->>'notes', '')), ''), v_level, v_includes, v_set)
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

-- Self-assertions, run at apply time: the column is there and empty everywhere, the function keeps its grants and now knows the
-- key, and the table is still closed.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pricing_training_lines' and column_name = 'rate_key' and is_nullable = 'YES') then
    raise exception 'pricing_training_lines: rate_key must exist and be nullable';
  end if;
  if exists (select 1 from public.pricing_training_lines where rate_key is not null) then
    raise exception 'pricing_training_lines: every existing row must follow nothing';
  end if;
  if has_table_privilege('authenticated', 'public.pricing_training_lines', 'select') or has_table_privilege('anon', 'public.pricing_training_lines', 'select') then
    raise exception 'pricing_training_lines: the table must be closed';
  end if;
  if has_function_privilege('anon', 'public.pricing_training_save(uuid, jsonb)', 'execute') or not has_function_privilege('authenticated', 'public.pricing_training_save(uuid, jsonb)', 'execute') then
    raise exception 'pricing_training_save: open to signed-in people only';
  end if;
  if position('rate_key' in pg_get_functiondef('public.pricing_training_save(uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'pricing_training_save: must carry rate_key';
  end if;
end $$;

commit;
