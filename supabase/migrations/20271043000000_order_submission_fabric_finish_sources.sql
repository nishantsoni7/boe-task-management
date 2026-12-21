-- Orders: where each fabric / finish choice comes from (owner, 21 Dec 2026, fabric selection plan step 3). On a PI's or an Order's
-- Approvals tab a choice (one heading of one product: "Seat Fabric", "Fabric Approval", "Metal Finish"...) may now keep, beside its
-- value and picture, the same four facts a quotation's client choice keeps (20271042000000):
--   * source   'stock' (ERP fabric stock), 'catalog' (BOE Standard, the Fabric Library), 'client' (the client supplies it),
--              'code' (custom catalogue: we order it, the client pays) or 'other';
--   * code     the fabric's code, up to 80 characters;
--   * supplier the custom catalogue's name, up to 120 characters;
--   * ref      the stock fabric it was picked from ("R:SULA / 114", "O:1061"), up to 80 characters, only with source 'stock',
--              so the page can show the metres in stock now. A name and a roll number, never the rack.
-- All four are optional: a choice without them reads exactly as before, and the workbook's own values (sheet_finish) never carry them.
-- Only order_submission_fabric_finish_check_finish's body changes (same signature, same grants: none, it is called by the save functions,
-- which run as their owner). The old rule is a subset of the new one and the stored rows are not re-checked, so nothing stored changes.
-- No table, column or row changes: no backup is needed under the owner's rule.
-- Rollback (by hand): re-create order_submission_fabric_finish_check_finish from 20270431000000; stored choices keep their extra keys,
-- which the app then ignores.

begin;

create or replace function public.order_submission_fabric_finish_check_finish(p_submission_id uuid, p_finish jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_el jsonb;
  v_out jsonb := '[]'::jsonb;
  v_heading text;
  v_value text;
  v_path text;
  v_sha text;
  v_source text;
  v_code text;
  v_supplier text;
  v_ref text;
  v_count integer := 0;
begin
  if p_finish is null or jsonb_typeof(p_finish) = 'null' then return v_out; end if;
  if jsonb_typeof(p_finish) <> 'array' then
    raise exception 'FABRIC_FINISH_FINISH_INVALID: finish must be a list' using errcode = '22023';
  end if;
  for v_el in select * from jsonb_array_elements(p_finish) loop
    if jsonb_typeof(v_el) <> 'object' then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: each finish is an object' using errcode = '22023';
    end if;
    v_heading  := btrim(coalesce(v_el ->> 'heading', ''));
    v_value    := btrim(coalesce(v_el ->> 'value', ''));
    v_path     := nullif(btrim(coalesce(v_el ->> 'image_path', '')), '');
    v_sha      := nullif(btrim(coalesce(v_el ->> 'image_sha256', '')), '');
    v_source   := nullif(btrim(coalesce(v_el ->> 'source', '')), '');
    v_code     := nullif(btrim(coalesce(v_el ->> 'code', '')), '');
    v_supplier := nullif(btrim(coalesce(v_el ->> 'supplier', '')), '');
    v_ref      := nullif(btrim(coalesce(v_el ->> 'ref', '')), '');
    if v_heading = '' or char_length(v_heading) > 120 then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: a heading is required (at most 120 characters)' using errcode = '22023';
    end if;
    if char_length(v_value) > 500 then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: a value may be at most 500 characters' using errcode = '22023';
    end if;
    if v_source is not null and v_source not in ('stock', 'catalog', 'client', 'code', 'other') then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: unknown source' using errcode = '22023';
    end if;
    if char_length(coalesce(v_code, '')) > 80 or char_length(coalesce(v_supplier, '')) > 120 or char_length(coalesce(v_ref, '')) > 80 then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: a code or stock reference may be at most 80 characters, a catalogue 120' using errcode = '22023';
    end if;
    if v_ref is not null and v_source is distinct from 'stock' then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: a stock reference needs the source stock' using errcode = '22023';
    end if;
    if v_value = '' and v_path is null then
      continue;  -- nothing recorded under this heading
    end if;
    if v_path is not null then
      if v_sha is null or v_sha !~ '^[0-9a-f]{64}$' then
        raise exception 'FABRIC_FINISH_IMAGE_INVALID: a picture needs its sha256' using errcode = '22023';
      end if;
      if v_path !~ ('^submissions/' || p_submission_id::text || '/fabric-finish/[A-Za-z0-9._-]{1,60}/' || v_sha || '\.(png|jpg|webp)$') then
        raise exception 'FABRIC_FINISH_IMAGE_INVALID: the picture is not this PI''s own fabric-finish object' using errcode = '22023';
      end if;
    end if;
    v_count := v_count + 1;
    if v_count > 12 then
      raise exception 'FABRIC_FINISH_FINISH_INVALID: at most 12 finish choices per product' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'heading', v_heading, 'value', v_value, 'image_path', v_path, 'image_sha256', v_sha,
      'source', v_source, 'code', v_code, 'supplier', v_supplier, 'ref', v_ref)));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.order_submission_fabric_finish_check_finish(uuid, jsonb) from public, anon, authenticated;

-- Self-check: the old shape still passes unchanged, the new keys are kept, and the new rules refuse.
do $check$
declare
  v_id uuid := '00000000-0000-0000-0000-000000000001';
  v_out jsonb;
  v_failed boolean;
begin
  v_out := public.order_submission_fabric_finish_check_finish(v_id, '[{"heading":"Fabric Approval","value":"Tony 115"}]');
  if v_out <> '[{"heading":"Fabric Approval","value":"Tony 115"}]'::jsonb then
    raise exception 'SELF-CHECK: an old-shape choice changed: %', v_out;
  end if;
  v_out := public.order_submission_fabric_finish_check_finish(v_id,
    '[{"heading":"Seat Fabric","value":" SULA / 114 ","source":"stock","code":"114","ref":"R:SULA / 114","extra":"dropped"}]');
  if v_out <> '[{"heading":"Seat Fabric","value":"SULA / 114","source":"stock","code":"114","ref":"R:SULA / 114"}]'::jsonb then
    raise exception 'SELF-CHECK: a stock choice was not kept as given: %', v_out;
  end if;
  begin
    perform public.order_submission_fabric_finish_check_finish(v_id, '[{"heading":"Back","value":"x","source":"warehouse"}]');
    v_failed := false;
  exception when sqlstate '22023' then v_failed := true;
  end;
  if not v_failed then raise exception 'SELF-CHECK: an unknown source was accepted'; end if;
  begin
    perform public.order_submission_fabric_finish_check_finish(v_id, '[{"heading":"Back","value":"x","source":"catalog","ref":"R:SULA / 114"}]');
    v_failed := false;
  exception when sqlstate '22023' then v_failed := true;
  end;
  if not v_failed then raise exception 'SELF-CHECK: a stock reference without the source stock was accepted'; end if;
end $check$;

commit;
