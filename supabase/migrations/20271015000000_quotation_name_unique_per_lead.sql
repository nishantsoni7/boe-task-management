-- Every quotation has its own name (owner, 2026-12-12: "Each lead can have multiple quotations and so each quotation will require its own
-- unique name"; "Quotation name to be kept seperate then the Lead Name"; plan approved "Yes, build it").
--
-- 1. No two quotations on one lead share a name. Capitals and extra spaces do not make a name different. A partial unique index, so it holds
--    on every door (start, rename, moving a quotation to another lead). Quotations with no name, and old ones with no lead, are left alone.
-- 2. quotation_start (last defined in 20270816000000) also saves p_data->>'quote_name'.
-- 3. quotation_rename (20271007000000) no longer clears a name.
-- 4. quotation_request_send (20270814000200) refuses a quotation with no name.
-- 5. quotation_requests_list (20270814000200) adds quote_name, for the Requests page's own Quotation column.
-- Nothing else in the four functions changes.
--
-- shortcut: quotation_start accepts a start with no name, so screens still open on the old code keep working while the new code goes out. The
-- screens require the name. Require it here too, in a later migration, if unnamed quotations keep appearing.
--
-- Adds an index to a table: take a backup before applying. Apply BEFORE the code merges.
-- ROLLBACK: drop index public.quotations_lead_name_key; run quotation_start from 20270816000000, quotation_rename from 20271007000000,
-- quotation_request_send and quotation_requests_list from 20270814000200 again.

begin;

do $$
begin
  if exists (select 1 from public.quotations where quote_name is not null and lead_id is not null
             group by lead_id, lower(regexp_replace(btrim(quote_name), '\s+', ' ', 'g')) having count(*) > 1) then
    raise exception 'QUOTATION_NAME_UNIQUE: two quotations on one lead already share a name; rename one of them first';
  end if;
end $$;

create unique index if not exists quotations_lead_name_key on public.quotations (lead_id, lower(regexp_replace(btrim(quote_name), '\s+', ' ', 'g')))
  where quote_name is not null and lead_id is not null;

create or replace function public.quotation_start(p_lead uuid, p_data jsonb default '{}'::jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  a record; l public.sales_leads; v_owner uuid; v_id uuid; v_no text; v_name text; v_note text; v_src text;
  v_want text := nullif(btrim(coalesce(p_data->>'owner_id', '')), '');
  v_qname text := nullif(regexp_replace(btrim(coalesce(p_data->>'quote_name', '')), '\s+', ' ', 'g'), '');
begin
  select * into a from public.quotation_actor();
  if not (a.p_create or a.p_admin) then
    raise exception 'QUOTATIONS_FORBIDDEN: you may not start quotations' using errcode = '42501';
  end if;
  if not public.module_entry_open('sales') then
    raise exception 'SALES_FORBIDDEN' using errcode = '42501';
  end if;
  select * into l from public.sales_leads where id = p_lead;
  if l.id is null or not public.sales_lead_visible(l.assigned_to, l.created_by) then
    raise exception 'SALES_NOT_FOUND' using errcode = 'P0002';
  end if;
  if l.stage = 'dead' then
    raise exception 'QUOTATION_LEAD_CLOSED: Lead % is marked Dead; reopen the lead on the Lead Board before making a quotation', l.lead_no using errcode = '22023';
  end if;

  v_owner := a.p_uid;
  if v_want is not null and v_want::uuid <> a.p_uid then
    if not (a.p_admin or (a.p_edit and a.p_view_all)) then
      raise exception 'QUOTATIONS_FORBIDDEN: only an administrator or the pricing desk may start a quotation for somebody else' using errcode = '42501';
    end if;
    if not public.quotation_can_own(v_want::uuid) then
      raise exception 'QUOTATION_INVALID: that person cannot own quotations' using errcode = '22023';
    end if;
    v_owner := v_want::uuid;
  end if;
  if char_length(v_qname) > 80 then raise exception 'QUOTATION_INVALID: the quotation name is at most 80 characters' using errcode = '22023'; end if;

  v_name := coalesce(nullif(btrim(l.name), ''), 'Lead ' || l.lead_no);
  v_note := 'From lead ' || l.lead_no || coalesce(' · ' || left(btrim(l.requirement), 800), '');
  v_src := coalesce(nullif(left(btrim(coalesce(p_data->>'source', '')), 120), ''), 'Sales lead');
  v_no := 'QT-' || public.quotation_initials(v_owner) || '-' || lpad(nextval('public.quotation_no_seq')::text, 5, '0');

  insert into public.quotations (quote_no, client_name, contact_name, contact_phone, client_email, delivery_city, project_type, client_type,
                                 internal_notes, gst_mode, source, lead_id, owner_id, created_by, quote_name)
  values (v_no, left(v_name, 160), nullif(left(btrim(coalesce(l.name, '')), 120), ''), l.phone_e164, nullif(left(l.email, 160), ''),
          nullif(left(btrim(coalesce(l.location, '')), 80), ''), l.client_type, l.contact_role, v_note, 'igst', v_src, l.id, v_owner, a.p_uid, v_qname)
  returning id into v_id;

  insert into public.quotation_events (quotation_id, actor_id, kind, detail)
  values (v_id, a.p_uid, 'created', jsonb_build_object('quote_no', v_no, 'lead_id', l.id, 'lead_no', l.lead_no)
                                    || case when v_owner <> a.p_uid then jsonb_build_object('for_owner', v_owner) else '{}'::jsonb end);
  return v_id;
exception
  when check_violation or not_null_violation or invalid_text_representation then
    raise exception 'QUOTATION_INVALID: %', sqlerrm using errcode = '22023';
end $$;
revoke all on function public.quotation_start(uuid, jsonb) from public, anon;
grant execute on function public.quotation_start(uuid, jsonb) to authenticated;

create or replace function public.quotation_rename(p_id uuid, p_name text, p_expected_updated_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations; v text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), ''); t timestamptz;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_id for update;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501'; end if;
  if p_expected_updated_at is not null and q.updated_at <> p_expected_updated_at then
    raise exception 'QUOTATION_STALE: this quotation was saved by somebody else after you opened it' using errcode = '40001';
  end if;
  if v is null then raise exception 'QUOTATION_INVALID: give this quotation a name' using errcode = '22023'; end if;
  if char_length(v) > 80 then raise exception 'QUOTATION_INVALID: the quotation name is at most 80 characters' using errcode = '22023'; end if;
  update public.quotations set quote_name = v where id = p_id returning updated_at into t;
  return jsonb_build_object('quote_name', v, 'updated_at', t);
end $$;
revoke all on function public.quotation_rename(uuid, text, timestamptz) from public, anon;
grant execute on function public.quotation_rename(uuid, text, timestamptz) to authenticated;

create or replace function public.quotation_request_send(p_quotation uuid, p_to uuid, p_kind text, p_note text default null)
returns uuid language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations; v_id uuid;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_quotation for update;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then
    raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501';
  end if;
  if q.status not in ('draft', 'sent', 'negotiating') then
    raise exception 'QUOTATION_LOCKED: a % quotation cannot be sent to a senior', q.status using errcode = '22023';
  end if;
  if p_kind not in ('price', 'verify') then raise exception 'QUOTATION_INVALID: choose what you need from them' using errcode = '22023'; end if;
  if p_to is null or p_to = a.p_uid or not public.quotation_is_desk(p_to) then
    raise exception 'QUOTATION_INVALID: choose a senior who can price quotations' using errcode = '22023';
  end if;
  if exists (select 1 from public.quotation_requests r where r.quotation_id = p_quotation and r.status = 'pending') then
    raise exception 'QUOTATION_LOCKED: this quotation is already with a senior' using errcode = '22023';
  end if;
  if q.quote_name is null then
    raise exception 'QUOTATION_INVALID: name this quotation first (the ⋯ menu, Rename), then send it' using errcode = '22023';
  end if;
  insert into public.quotation_requests (quotation_id, requested_by, to_user, kind, note)
  values (p_quotation, a.p_uid, p_to, p_kind, nullif(left(btrim(coalesce(p_note, '')), 1000), ''))
  returning id into v_id;
  insert into public.quotation_events (quotation_id, actor_id, kind, detail)
  values (p_quotation, a.p_uid, 'asked', jsonb_build_object('to', p_to, 'kind', p_kind, 'request', v_id));
  return v_id;
end $$;
revoke all on function public.quotation_request_send(uuid, uuid, text, text) from public, anon;
grant execute on function public.quotation_request_send(uuid, uuid, text, text) to authenticated;

create or replace function public.quotation_requests_list()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.quotation_actor();
  return coalesce((
    select jsonb_agg(public.quotation_request_json(r) || jsonb_build_object(
      'quotation_id', q.id, 'quote_no', q.quote_no, 'quote_name', q.quote_name, 'client_name', q.client_name, 'project_name', q.project_name,
      'quotation_status', q.status,
      'value', public.quotation_value_before_gst(q.id),
      'lead_no', (select l.lead_no from public.sales_leads l where l.id = q.lead_id)) order by r.created_at desc)
    from (select * from public.quotation_requests x
          where a.p_admin or x.requested_by = a.p_uid or x.to_user = a.p_uid
          order by x.created_at desc limit 500) r
    join public.quotations q on q.id = r.quotation_id), '[]'::jsonb);
end $$;
revoke all on function public.quotation_requests_list() from public, anon;
grant execute on function public.quotation_requests_list() to authenticated;

do $$
declare f text;
begin
  foreach f in array array['public.quotation_start(uuid, jsonb)', 'public.quotation_rename(uuid, text, timestamptz)',
    'public.quotation_request_send(uuid, uuid, text, text)', 'public.quotation_requests_list()'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'QUOTATION_NAME_UNIQUE: grants are wrong on %', f;
    end if;
  end loop;
  if to_regclass('public.quotations_lead_name_key') is null then
    raise exception 'QUOTATION_NAME_UNIQUE: the index is missing';
  end if;
end $$;

commit;
