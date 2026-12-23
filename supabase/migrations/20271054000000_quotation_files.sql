-- Quotations: files (owner, 23 Dec 2026). Drawings and other files on a product, and documents on the whole quotation.
-- TEAM ONLY: quotation_client_doc lists its fields by name, so neither reaches the client link, a sent version or a PDF.
--
-- ADDS: a private bucket quotation-files (25 MB); quotation_lines.files; the closed table quotation_documents with three
-- functions; quotation_save re-issued to carry files. No existing row changes.
-- APPLY BEFORE the code is deployed (the screen hides files until then).
-- shortcut: objects are never deleted (a removed or orphaned file stays in the bucket, so Undo and copies keep working);
-- add a sweep like quotation_pictures_unused if storage grows.
-- ROLLBACK: restore quotation_save from 20271022000000; drop the three functions and quotation_documents; drop column
-- quotation_lines.files and quotation_files_ok; drop the two storage policies and quotation_files_can; empty and drop the bucket.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quotation-files', 'quotation-files', false, 26214400, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv', 'text/plain', 'application/acad', 'image/vnd.dxf'
])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- A person with Quotations may read (a path is only ever learnt from a quotation they may see); adding needs Create or
-- Edit and goes into their own folder.
create function public.quotation_files_can(p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.quotation_actor();
  return not p_write or a.p_create or a.p_edit;
exception when insufficient_privilege then return false;
end $$;
revoke all on function public.quotation_files_can(boolean) from public, anon;
grant execute on function public.quotation_files_can(boolean) to authenticated;

create policy "quotation_files_select" on storage.objects for select to authenticated
  using (bucket_id = 'quotation-files' and public.quotation_files_can(false));
create policy "quotation_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'quotation-files' and split_part(storage.objects.name, '/', 1) = auth.uid()::text
              and public.quotation_files_can(true));

create function public.quotation_files_ok(p jsonb)
returns boolean language sql immutable set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(p) <> 'array' then false else jsonb_array_length(p) <= 10 and not exists (
    select 1 from jsonb_array_elements(p) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'path', '') !~ '^[0-9a-f-]{36}/[^/]{1,200}$'
       or length(coalesce(e->>'name', '')) not between 1 and 200
       or jsonb_typeof(e->'size') is distinct from 'number') end
$$;

alter table public.quotation_lines add column files jsonb not null default '[]'::jsonb
  constraint quotation_lines_files_ok check (public.quotation_files_ok(files));

create table public.quotation_documents (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations (id) on delete cascade,
  path text not null check (path ~ '^[0-9a-f-]{36}/[^/]{1,200}$'),
  name text not null check (length(name) between 1 and 200),
  size bigint not null check (size between 1 and 26214400),
  added_by uuid not null,
  added_at timestamptz not null default now(),
  unique (quotation_id, path)
);
alter table public.quotation_documents enable row level security;
revoke all on table public.quotation_documents from public, anon, authenticated;
grant all on table public.quotation_documents to service_role;

-- Documents are their own rows and save at once: they never touch quotations, so an open editor does not go stale.
create function public.quotation_documents_list(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_id;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then
    raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'path', d.path, 'name', d.name, 'size', d.size, 'added_at', d.added_at,
             'added_by', (select u.full_name from public.users u where u.id = d.added_by)) order by d.added_at, d.id)
           from public.quotation_documents d where d.quotation_id = p_id), '[]'::jsonb);
end $$;

create function public.quotation_document_add(p_id uuid, p_path text, p_name text, p_size bigint)
returns void language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_id for update;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then
    raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then
    raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501';
  end if;
  if (select count(*) from public.quotation_documents d where d.quotation_id = p_id) >= 20 then
    raise exception 'QUOTATION_INVALID: at most 20 documents on a quotation' using errcode = '22023';
  end if;
  insert into public.quotation_documents (quotation_id, path, name, size, added_by)
  values (p_id, p_path, btrim(p_name), p_size, a.p_uid)
  on conflict (quotation_id, path) do nothing;
end $$;

create function public.quotation_document_remove(p_document uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations;
begin
  select * into a from public.quotation_actor();
  select x.* into q from public.quotations x join public.quotation_documents d on d.quotation_id = x.id where d.id = p_document;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then
    raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then
    raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501';
  end if;
  delete from public.quotation_documents where id = p_document;
end $$;

revoke all on function public.quotation_files_ok(jsonb) from public, anon;
grant execute on function public.quotation_files_ok(jsonb) to authenticated, service_role;
revoke all on function public.quotation_documents_list(uuid) from public, anon;
revoke all on function public.quotation_document_add(uuid, text, text, bigint) from public, anon;
revoke all on function public.quotation_document_remove(uuid) from public, anon;
grant execute on function public.quotation_documents_list(uuid) to authenticated;
grant execute on function public.quotation_document_add(uuid, text, text, bigint) to authenticated;
grant execute on function public.quotation_document_remove(uuid) to authenticated;

create or replace function public.quotation_save(p_id uuid, p_doc jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  a record; q public.quotations; h jsonb := coalesce(p_doc->'header', '{}'::jsonb);
  v jsonb; ord bigint; v_area uuid; keys jsonb := '{}'::jsonb; n_areas int := 0; n_lines int := 0;
  old_refs jsonb; old_choices jsonb; old_costing jsonb; old_files jsonb;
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

  -- And for the product's files (20271054000000), so an older browser tab does not drop them.
  select coalesce(jsonb_object_agg(l.position::text || '|' || l.name, l.files), '{}'::jsonb) into old_files
    from public.quotation_lines l where l.quotation_id = p_id and l.files <> '[]'::jsonb;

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
      qty_per_unit, qty_fixed, unit_price, tax_rate, image_path, is_optional, client_note, internal_note, reference_images, client_choices, costing, files)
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
           else coalesce(old_costing->((ord - 1)::text || '|' || btrim(v->>'name')), '{}'::jsonb) end,
      case when v ? 'files' then coalesce(nullif(v->'files', 'null'::jsonb), '[]'::jsonb)
           else coalesce(old_files->((ord - 1)::text || '|' || btrim(v->>'name')), '[]'::jsonb) end);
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

