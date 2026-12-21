-- Rehearsal checks for the Incentives owner tools (20271044000000). EXECUTED against the real schema, rolled back.
--
-- HOW TO USE (everything is rolled back; nothing remains):
--   1. node scripts/dev/rehearse-migration.mjs supabase/migrations/20271044000000_incentive_owner_tools.sql \
--        supabase/tests/incentives_owner_tools_rehearsal_footer.sql <out.sql>
--   2. supabase db query --linked --file <out.sql>      (Windows path, MSYS_NO_PATHCONV=1)
-- The last row printed must be REHEARSAL OK.
--
-- It holds NO scheme value: the two documents it stores are made-up placeholders, inside the transaction only.
-- It proves, as each kind of person: the owner account is allowed (list, read a page, read a rule set, a missing
-- key); every other kind of person is REFUSED with the same refusal, including an administrator and a person wrongly
-- granted owner_tools (the second lock); a signed-out caller and anon are refused; the table cannot be touched by a
-- client role; the lock itself cannot be called by a client role.

create function public.zz_expect(p_sql text, p_prefix text)
returns void
language plpgsql
as $$
begin
  execute p_sql;
  raise exception 'REHEARSAL: expected a refusal starting "%" but it succeeded: %', p_prefix, p_sql;
exception when others then
  if sqlerrm like 'REHEARSAL:%' then raise; end if;
  if sqlerrm not like p_prefix || '%' then
    raise exception 'REHEARSAL: wanted a refusal starting "%", got "%" for %', p_prefix, sqlerrm, p_sql;
  end if;
end;
$$;
grant execute on function public.zz_expect(text, text) to anon, authenticated;

create temp table zz_ctx (owner uuid, admin_plain uuid, admin_wrong uuid, p_all uuid, p_wrong uuid, p_none uuid);
grant select on zz_ctx to anon, authenticated;
create temp table zz_notes (note text);
grant select, insert on zz_notes to anon, authenticated;

-- ── Block 0: what the migration itself left (as the database owner, before any fixture grant) ──────────
do $t$
declare
  v_holders int;
  v_owner uuid;
begin
  select u.id into v_owner from public.users u where u.employee_code = 'TEST-001' limit 1;
  if v_owner is null then raise exception 'REHEARSAL: the owner account (TEST-001) does not exist, so it cannot be tested'; end if;

  select count(*) into v_holders
    from public.employee_permission_overrides o
    join public.permission_actions pa on pa.id = o.action_id and pa.action_key = 'owner_tools'
   where o.allowed and o.revoked_at is null;
  if v_holders <> 1 then raise exception 'REHEARSAL: exactly one person must hold owner_tools after the migration, found %', v_holders; end if;
  if not exists (select 1 from public.employee_permission_overrides o
                   join public.permission_actions pa on pa.id = o.action_id and pa.action_key = 'owner_tools'
                  where o.user_id = v_owner and o.allowed and o.revoked_at is null) then
    raise exception 'REHEARSAL: the one holder is not the owner account';
  end if;
  if exists (select 1 from public.incentive_owner_docs) then raise exception 'REHEARSAL: the store must start empty'; end if;
  if exists (select 1 from public.role_permissions rp join public.permission_actions pa on pa.id = rp.action_id where pa.action_key = 'owner_tools') then
    raise exception 'REHEARSAL: a role holds owner_tools';
  end if;
end $t$;

-- ── Block 1: fixtures, inside the transaction only ──────────────────────────────────────────────────
do $t$
declare
  v_owner uuid; v_admin_plain uuid; v_admin_wrong uuid; v_plain uuid[]; v_mgrs uuid[];
begin
  select u.id into v_owner from public.users u where u.employee_code = 'TEST-001' limit 1;
  -- The owner is normally the ONLY administrator, so two managers are made administrators INSIDE this transaction
  -- (rolled back with everything else) to prove that an administrator, with or without a stray grant, is refused.
  v_mgrs := array(select u.id from public.users u
                   where u.role in ('admin', 'manager') and u.is_active and coalesce(u.is_deleted, false) = false and u.id <> v_owner
                   order by u.created_at limit 2);
  if cardinality(v_mgrs) < 1 then raise exception 'REHEARSAL: need a manager or administrator other than the owner account'; end if;
  v_admin_plain := v_mgrs[1];
  v_admin_wrong := case when cardinality(v_mgrs) >= 2 then v_mgrs[2] else null end;
  begin
    update public.users set role = 'admin' where id = any (v_mgrs);
  exception when others then
    insert into zz_notes values (format('could not make the manager(s) administrators here (%s): they were tested as managers', sqlerrm));
  end;
  v_plain := array(select u.id from public.users u
                    where u.is_active and coalesce(u.is_deleted, false) = false and u.role = 'member' and u.id <> v_owner
                    order by u.created_at desc limit 3);
  if cardinality(v_plain) < 3 then raise exception 'REHEARSAL: need three ordinary active people'; end if;
  if v_admin_wrong is null then
    insert into zz_notes values ('only one other manager/administrator: the wrongly-granted-administrator case was skipped');
  end if;

  insert into zz_ctx values (v_owner, v_admin_plain, v_admin_wrong, v_plain[1], v_plain[2], v_plain[3]);

  -- p_all holds EVERY other incentive grant; p_wrong and (if there is one) admin_wrong hold owner_tools by mistake
  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select g.u, pm.id, pa.id, true, g.u, now()
    from (values (v_plain[1], 'view'), (v_plain[1], 'edit'), (v_plain[1], 'view_all'), (v_plain[1], 'manage'),
                 (v_plain[1], 'approve_incentives'),
                 (v_plain[2], 'view'), (v_plain[2], 'owner_tools')) as g(u, act)
    join public.permission_actions pa on pa.action_key = g.act
   cross join (select id from public.permission_modules where module_key = 'incentives') pm;
  if v_admin_wrong is not null then
    insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
    select v_admin_wrong, pm.id, pa.id, true, v_admin_wrong, now()
      from public.permission_actions pa cross join (select id from public.permission_modules where module_key = 'incentives') pm
     where pa.action_key in ('owner_tools', 'view');
  end if;

  -- three made-up documents (placeholders, not the owner's content)
  insert into public.incentive_owner_docs (doc_key, title, kind, body, payload, sort_order)
  values ('rehearsal-page', 'Rehearsal page', 'page', '<p>placeholder</p>', null, 1),
         ('rehearsal-rules', 'Rehearsal rules', 'rules', null, '{"placeholder": true}'::jsonb, 2),
         ('rehearsal-structure', 'Rehearsal structure', 'structure', null, '{"placeholder": true}'::jsonb, 3);

  -- the shape check refuses a mixed row and the reserved key
  begin
    insert into public.incentive_owner_docs (doc_key, title, kind, body, payload) values ('mixed', 'x', 'page', 'a', '{}'::jsonb);
    raise exception 'REHEARSAL: a page with a payload was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.incentive_owner_docs (doc_key, title, kind, body) values ('mixed-two', 'x', 'structure', 'a');
    raise exception 'REHEARSAL: a structure page with text was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.incentive_owner_docs (doc_key, title, kind, body) values ('calculator', 'x', 'page', 'a');
    raise exception 'REHEARSAL: the reserved key was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.incentive_owner_docs (doc_key, title, kind, body) values ('Bad Key', 'x', 'page', 'a');
    raise exception 'REHEARSAL: a bad key was accepted';
  exception when check_violation then null; end;
end $t$;

-- ── Block 2: the owner account (the ONLY allowed caller) ────────────────────────────────────────────
set local role authenticated;

do $t$
declare
  c zz_ctx%rowtype; v_list jsonb; v_doc jsonb;
begin
  select * into c from zz_ctx;
  perform set_config('request.jwt.claims', json_build_object('sub', c.owner, 'role', 'authenticated')::text, true);

  if not public.module_entry_open('incentives') then raise exception 'REHEARSAL: the owner account cannot enter the Incentives module'; end if;

  v_list := public.incentive_owner_docs_list();
  if jsonb_array_length(v_list) <> 3 then raise exception 'REHEARSAL: the owner should see all three documents, got %', v_list; end if;
  if v_list -> 0 ->> 'doc_key' <> 'rehearsal-page' or v_list -> 1 ->> 'doc_key' <> 'rehearsal-rules' or v_list -> 2 ->> 'doc_key' <> 'rehearsal-structure' then
    raise exception 'REHEARSAL: the list is not in sort order: %', v_list;
  end if;
  if v_list::text like '%placeholder%' then raise exception 'REHEARSAL: the list must not carry any content'; end if;

  v_doc := public.incentive_owner_doc_read('rehearsal-page');
  if v_doc ->> 'body' <> '<p>placeholder</p>' or v_doc ->> 'kind' <> 'page' or (v_doc -> 'payload') <> 'null'::jsonb then
    raise exception 'REHEARSAL: the page did not come back as stored: %', v_doc;
  end if;
  v_doc := public.incentive_owner_doc_read('rehearsal-rules');
  if (v_doc -> 'payload' ->> 'placeholder') <> 'true' or v_doc ->> 'kind' <> 'rules' or (v_doc -> 'body') <> 'null'::jsonb then
    raise exception 'REHEARSAL: the rule set did not come back as stored: %', v_doc;
  end if;
  v_doc := public.incentive_owner_doc_read('rehearsal-structure');
  if (v_doc -> 'payload' ->> 'placeholder') <> 'true' or v_doc ->> 'kind' <> 'structure' or (v_doc -> 'body') <> 'null'::jsonb then
    raise exception 'REHEARSAL: the structure page did not come back as stored: %', v_doc;
  end if;
  perform public.zz_expect('select public.incentive_owner_doc_read(''no-such-page'')', 'INCENTIVE_OWNER_DOC_NOT_FOUND');
end $t$;

-- ── Block 3: everybody else is refused with the same refusal ────────────────────────────────────────
do $t$
declare
  c zz_ctx%rowtype; who uuid; label text;
begin
  select * into c from zz_ctx;
  for who, label in
    select x.u, x.l from (values
      (c.admin_plain, 'an administrator without the grant'),
      (c.admin_wrong, 'an administrator wrongly granted owner_tools'),
      (c.p_all,       'a person with every other incentive grant'),
      (c.p_wrong,     'an ordinary person wrongly granted owner_tools'),
      (c.p_none,      'an ordinary person with nothing')) as x(u, l)
     where x.u is not null
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    perform public.zz_expect('select public.incentive_owner_docs_list()', 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect('select public.incentive_owner_doc_read(''rehearsal-page'')', 'INCENTIVE_FORBIDDEN');
    -- a key that does not exist reveals nothing more than one that does
    perform public.zz_expect('select public.incentive_owner_doc_read(''no-such-page'')', 'INCENTIVE_FORBIDDEN');
    -- the lock itself is internal
    perform public.zz_expect('select public.incentive_assert_owner()', 'permission denied');
    -- the table is closed
    perform public.zz_expect('select * from public.incentive_owner_docs', 'permission denied');
    perform public.zz_expect('insert into public.incentive_owner_docs (doc_key, title, kind, body) values (''x'', ''x'', ''page'', ''x'')', 'permission denied');
    perform public.zz_expect('update public.incentive_owner_docs set title = ''x''', 'permission denied');
    perform public.zz_expect('delete from public.incentive_owner_docs', 'permission denied');
  end loop;

  -- signed out
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  perform public.zz_expect('select public.incentive_owner_docs_list()', 'INCENTIVE_UNAUTHENTICATED');
  perform public.zz_expect('select public.incentive_owner_doc_read(''rehearsal-page'')', 'INCENTIVE_UNAUTHENTICATED');
end $t$;

-- ── Block 4: anon ───────────────────────────────────────────────────────────────────────────────────
set local role anon;
do $t$
begin
  perform public.zz_expect('select public.incentive_owner_docs_list()', 'permission denied');
  perform public.zz_expect('select public.incentive_owner_doc_read(''rehearsal-page'')', 'permission denied');
  perform public.zz_expect('select * from public.incentive_owner_docs', 'permission denied');
end $t$;

reset role;
drop function public.zz_expect(text, text);
select 'REHEARSAL OK' as result, coalesce((select string_agg(note, ' | ') from zz_notes), 'every optional check ran') as notes;
