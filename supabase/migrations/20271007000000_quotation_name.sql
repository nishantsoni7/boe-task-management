-- A name for each quotation, seen only inside BOE (owner, 2026-12-11: "When we create multiple quotations for same customer, we should be able to
-- rename it so we can differentiate from the name"; plan approved "Yes, build it"). The Project box could not be reused: it heads the client's
-- quotation and the WhatsApp message.
--
-- 1. quotations.quote_name (text, 1 to 80 characters, or NULL = no name). Never printed, never on the client link (quotation_client_doc and
--    quotation_public are NOT changed), never copied by quotation_save (which reads named keys only).
-- 2. quotation_rename(id, name, expected_updated_at): saves it, for whoever may edit the quotation (the same checks as quotation_save), at ANY
--    status: the name is internal, so a sent or confirmed quotation may be renamed too. '' or spaces = no name. The updated_at trigger moves the
--    save stamp, as any save does; given expected_updated_at, it refuses when somebody saved after it (the builder sends its own stamp, so a person
--    with unsaved changes may rename and then still save). Returns the name and the new stamp.
-- 3. quotation_list (last defined in 20270817000000) adds quote_name and may_edit, so the list shows the name and offers Rename. Nothing else in it changes.
-- quotation_get needs no change: it returns to_jsonb of the row, which now carries quote_name.
-- Adds a column (no data changed): take a backup before applying.
--
-- Rollback: re-create quotation_list from 20270817000000; drop function public.quotation_rename(uuid, text, timestamptz);
-- alter table public.quotations drop column quote_name.

begin;

alter table public.quotations add column if not exists quote_name text;
alter table public.quotations drop constraint if exists quotations_quote_name_len;
alter table public.quotations add constraint quotations_quote_name_len check (quote_name is null or char_length(quote_name) between 1 and 80);

create or replace function public.quotation_rename(p_id uuid, p_name text, p_expected_updated_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations; v text := nullif(btrim(coalesce(p_name, '')), ''); t timestamptz;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_id for update;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501'; end if;
  if p_expected_updated_at is not null and q.updated_at <> p_expected_updated_at then
    raise exception 'QUOTATION_STALE: this quotation was saved by somebody else after you opened it' using errcode = '40001';
  end if;
  if char_length(v) > 80 then raise exception 'QUOTATION_INVALID: the quotation name is at most 80 characters' using errcode = '22023'; end if;
  update public.quotations set quote_name = v where id = p_id returning updated_at into t;
  return jsonb_build_object('quote_name', v, 'updated_at', t);
end $$;
revoke all on function public.quotation_rename(uuid, text, timestamptz) from public, anon;
grant execute on function public.quotation_rename(uuid, text, timestamptz) to authenticated;

create or replace function public.quotation_list(p_scope text default 'mine')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record; v jsonb;
begin
  select * into a from public.quotation_actor();
  if p_scope not in ('mine', 'all') then raise exception 'QUOTATION_INVALID: scope' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(r order by r.updated_at desc), '[]'::jsonb) into v from (
    select q.id, q.quote_no, q.quote_name, q.status, q.client_name, q.project_name, q.owner_id,
           (select u.full_name from public.users u where u.id = q.owner_id) as owner_name,
           q.created_at, q.updated_at, q.sent_at, q.valid_days, (q.share_token is not null) as shared,
           (select count(*) from public.quotation_lines l where l.quotation_id = q.id) as line_count,
           (select l.image_path from public.quotation_lines l where l.quotation_id = q.id and l.image_path is not null
              order by l.position limit 1) as first_image,
           public.quotation_value_before_gst(q.id) as value_before_gst,
           (select max(e.at) from public.quotation_events e where e.quotation_id = q.id and e.kind = 'opened') as last_opened_at,
           public.quotation_delete_blocker(q, a.p_uid, a.p_admin, a.p_create, a.p_edit) is null as may_delete,
           public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) as may_edit
    from public.quotations q
    where (p_scope = 'all' and (a.p_admin or a.p_view_all))
       or q.owner_id = a.p_uid or q.created_by = a.p_uid
    order by q.updated_at desc
    limit 500
  ) r;
  return v;
end $$;
revoke all on function public.quotation_list(text) from public, anon;
grant execute on function public.quotation_list(text) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.quotation_rename(uuid, text, timestamptz)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_rename(uuid, text, timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.quotation_list(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_list(text)', 'execute') then
    raise exception 'QUOTATION_NAME: function grants are wrong';
  end if;
  if position('quote_name' in pg_get_functiondef('public.quotation_list(text)'::regprocedure)) = 0 then
    raise exception 'QUOTATION_NAME: the list does not carry the name';
  end if;
  if position('quote_name' in pg_get_functiondef('public.quotation_client_doc(uuid)'::regprocedure)) > 0 then
    raise exception 'QUOTATION_NAME: the client document must not carry the internal name';
  end if;
end $$;

commit;
