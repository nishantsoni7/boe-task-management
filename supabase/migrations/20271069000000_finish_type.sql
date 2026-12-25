-- Standard finishes: how a shade feels (gloss, satin, matt, textured, structure, metallic), beside its colour (owner, 25 Dec 2026).
-- One new column, and the same word kept on what Sales offers and the client approves. Existing shades and approvals are not changed.
begin;

do $dep$
begin
  if to_regprocedure('public.finish_standard_save(uuid, jsonb)') is null or to_regprocedure('public.order_finish_check_options(uuid, jsonb, jsonb)') is null then
    raise exception 'DEPENDENCY MISSING: 20271067000000_order_finish_approvals';
  end if;
end $dep$;

alter table public.finish_standards add column finish_type text
  constraint finish_standards_finish_type_known check (finish_type in ('gloss', 'satin', 'matt', 'texture', 'structure', 'metallic'));

-- As before, and finish_type. A page that does not know it yet sends no such key, and the stored word stays.
create or replace function public.finish_standard_save(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_path text := p_data->>'image_path';
begin
  if auth.uid() is null or not public.fabric_can_manage() then
    raise exception 'FINISH_FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'finish-standards' and o.name = v_path) then
    raise exception 'FINISH_INVALID: the photo has not finished uploading' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.finish_standards (material, name, code, image_path, finish_type, created_by)
    values (p_data->>'material', btrim(p_data->>'name'), btrim(p_data->>'code'), v_path, nullif(p_data->>'finish_type', ''), auth.uid()) returning id into v_id;
  else
    update public.finish_standards
       set name = btrim(p_data->>'name'), code = btrim(p_data->>'code'), image_path = v_path,
           is_active = coalesce((p_data->>'is_active')::boolean, is_active),
           finish_type = case when p_data ? 'finish_type' then nullif(p_data->>'finish_type', '') else finish_type end, updated_at = now()
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'FINISH_NOT_FOUND' using errcode = 'P0002'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'FINISH_CODE_TAKEN: this code is already used for this material' using errcode = '22023';
  when check_violation or not_null_violation then raise exception 'FINISH_INVALID: a name, a code and a photo are needed' using errcode = '22023';
end $$;

-- As before, and the finish type of a standard shade.
create or replace function public.order_finish_check_options(p_submission uuid, p_options jsonb, p_old jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare o jsonb; v_out jsonb := '[]'; v_new jsonb; v_source text;
begin
  if jsonb_typeof(coalesce(p_options, '[]')) <> 'array' or jsonb_array_length(coalesce(p_options, '[]')) > 3 then
    raise exception 'FINISH_INVALID: at most 3 options' using errcode = '22023';
  end if;
  for o in select * from jsonb_array_elements(coalesce(p_options, '[]')) loop
    v_source := o->>'source';
    if coalesce(v_source, '') not in ('standard', 'library', 'stock', 'custom', 'client')
       or btrim(coalesce(o->>'name', '')) = '' or char_length(o->>'name') > 200 or char_length(coalesce(o->>'code', '')) > 80
       or char_length(coalesce(o->>'ref', '')) > 80 then
      raise exception 'FINISH_INVALID: every option needs a name' using errcode = '22023';
    end if;
    if o->>'image_path' is null and v_source <> 'stock' then
      raise exception 'FINISH_PHOTO_NEEDED: % needs a photo', o->>'name' using errcode = '22023';
    end if;
    if o->>'image_path' is not null and not public.order_finish_path_ok(p_submission, o->>'image_path') then
      raise exception 'FINISH_INVALID: the picture does not belong to this order' using errcode = '22023';
    end if;
    v_new := jsonb_strip_nulls(jsonb_build_object('source', v_source, 'name', btrim(o->>'name'), 'code', nullif(btrim(o->>'code'), ''),
      'image_path', o->>'image_path', 'ref', case when v_source = 'stock' then o->>'ref' end,
      'finish', case when v_source = 'standard' and o->>'finish' in ('gloss', 'satin', 'matt', 'texture', 'structure', 'metallic') then o->>'finish' end));
    if exists (
      select 1 from jsonb_array_elements(coalesce(p_old, '[]')) x where x->>'ops_ok' = 'true' and (x - 'ops_ok') = v_new) then
      v_new := v_new || '{"ops_ok": true}';
    end if;
    v_out := v_out || jsonb_build_array(v_new);
  end loop;
  return v_out;
end $$;

do $check$
begin
  if has_function_privilege('anon', 'public.finish_standard_save(uuid, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.finish_standard_save(uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.order_finish_check_options(uuid, jsonb, jsonb)', 'execute') then
    raise exception 'SELF-CHECK: a finish function has the wrong grants';
  end if;
end $check$;

commit;
