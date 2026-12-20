-- Fabric per area, from our stock or anywhere else (owner, 20 Dec 2026, fabric selection plan step 2). A product's client choice may now
-- come from two more places:
--   * 'stock' = picked from the ERP fabric stock (Inventory > Fabric Stock); its new field 'ref' (up to 80 characters) names the stock
--     fabric ("R:SULA / 114" for a regular catalogue fabric, "O:1061" for a one-off entry) so the builder can show the metres in stock now;
--   * 'other' = anything else, described by its photo, name and code.
-- 'code' keeps its value and is shown as "Custom catalogue, we order it, client pays" (owner's choice the same day: priced, like before).
-- Areas (seat, back, piping...) need nothing new: each is an any-name choice (20270828000000).
-- Only quotation_line_choices_ok's body changes (same signature, same grants). The CHECK on quotation_lines.client_choices calls it, and the
-- old rule is a strict subset of the new one, so every stored row still passes (none held a choice on 20 Dec). No table, column or row
-- changes: no backup is needed under the owner's rule. quotation_costing_view treats every source but 'client' as priced, so a stock or other
-- fabric waits for its rate exactly as a catalog one does; quotation_client_doc copies every key but 'note', so the client's copy carries the
-- source and the ref (a name and a roll number, never the rack).
-- Rollback (by hand): once no row holds source 'stock' or 'other' or a 'ref', re-create quotation_line_choices_ok from 20270828000000.

begin;

create or replace function public.quotation_line_choices_ok(p jsonb)
returns boolean language sql immutable set search_path = public, pg_temp
as $$
  select p is null or (
    jsonb_typeof(p) = 'object'
    and (select count(*) from jsonb_object_keys(p)) <= 12
    and not exists (select 1 from jsonb_object_keys(p) k where k not in ('fabric', 'finish', 'stone', 'rope_weave') and k !~ '^x_[a-z0-9]{2,24}$')
    and not exists (
      select 1 from jsonb_each(p) e(k, v)
      where jsonb_typeof(e.v) <> 'object'
         or coalesce(e.v->>'source', '') not in ('catalog', 'client', 'code', 'stock', 'other')
         or coalesce(e.v->>'status', '') not in ('to_confirm', 'confirmed')
         or exists (select 1 from jsonb_object_keys(e.v) kk where kk not in ('source', 'label', 'name', 'code', 'supplier', 'used_for', 'note', 'photo', 'status', 'confirmed_on', 'ref'))
         or exists (select 1 from jsonb_each(e.v) f(fk, fv) where jsonb_typeof(f.fv) not in ('string', 'null'))
         or (e.k like 'x\_%' and btrim(coalesce(e.v->>'label', '')) = '')
         or char_length(coalesce(e.v->>'label', '')) > 40
         or char_length(coalesce(e.v->>'name', '')) > 200
         or char_length(coalesce(e.v->>'code', '')) > 80
         or char_length(coalesce(e.v->>'supplier', '')) > 120
         or char_length(coalesce(e.v->>'used_for', '')) > 160
         or char_length(coalesce(e.v->>'note', '')) > 400
         or char_length(coalesce(e.v->>'ref', '')) > 80
         or (coalesce(e.v->>'ref', '') <> '' and e.v->>'source' <> 'stock')
         or (coalesce(e.v->>'photo', '') <> '' and e.v->>'photo' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$')
         or (coalesce(e.v->>'confirmed_on', '') <> '' and (e.v->>'confirmed_on' !~ '^\d{4}-\d{2}-\d{2}$' or e.v->>'status' <> 'confirmed'))))
$$;
revoke all on function public.quotation_line_choices_ok(jsonb) from public, anon, authenticated;

-- Self-check: refuse to commit if the rule is not what the page relies on.
do $$
begin
  if has_function_privilege('anon', 'public.quotation_line_choices_ok(jsonb)', 'execute') then
    raise exception 'QUOTATION_CHOICES_STOCK_OTHER: the checker must not be open to anon';
  end if;
  if not public.quotation_line_choices_ok('{"x_mf0a1b2c":{"source":"stock","status":"to_confirm","label":"Seat","name":"SULA / 114","code":"114","ref":"R:SULA / 114"}}'::jsonb)
     or not public.quotation_line_choices_ok('{"x_mf0a1b2d":{"source":"other","status":"to_confirm","label":"Piping","name":"Brass cord"}}'::jsonb)
     or not public.quotation_line_choices_ok('{"fabric":{"source":"code","status":"confirmed","confirmed_on":"2026-12-20","supplier":"D''Decor"}}'::jsonb)
     or not public.quotation_line_choices_ok('{"x_mf0a1b2c":{"source":"client","status":"to_confirm","label":"Leather"}}'::jsonb)
     or public.quotation_line_choices_ok('{"fabric":{"source":"catalog","status":"to_confirm","ref":"R:SULA / 114"}}'::jsonb)
     or public.quotation_line_choices_ok(jsonb_build_object('fabric', jsonb_build_object('source', 'stock', 'status', 'to_confirm', 'ref', repeat('a', 81))))
     or public.quotation_line_choices_ok('{"fabric":{"source":"stock","status":"to_confirm","rack":"A-3"}}'::jsonb)
     or public.quotation_line_choices_ok('{"fabric":{"source":"shop","status":"to_confirm"}}'::jsonb) then
    raise exception 'QUOTATION_CHOICES_STOCK_OTHER: the choices checker is wrong';
  end if;
end $$;

commit;
