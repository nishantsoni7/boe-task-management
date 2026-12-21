-- Rehearsal checks for the owner's saved figures (20271045000000). EXECUTED against the real schema, rolled back.
--
-- HOW TO USE (everything is rolled back; nothing remains). Run it from the main repo folder, which holds the
-- supabase link; the files are given by full path:
--   1. node scripts/dev/rehearse-migration.mjs supabase/migrations/20271045000000_incentive_owner_figures.sql \
--        supabase/tests/incentives_owner_figures_rehearsal_footer.sql <out.sql>
--   2. supabase db query --linked --file <out.sql>      (Windows path, MSYS_NO_PATHCONV=1)
-- The last row printed must be REHEARSAL OK.
--
-- The live store already holds the owner's pages, so nothing here assumes it is empty: the fixtures use their own
-- keys. It holds NO scheme value: the figures it saves are made-up numbers, inside the transaction only.
-- It proves, as each kind of person: the owner account may save figures on a structure page and read them back with
-- the time; a stale save, an unknown figure name, a negative, a fraction, an oversize set, a bad rate name and a
-- save on a page or a rule set or a missing key are all refused; every other kind of person is REFUSED with the same
-- refusal as for the other doors (including an administrator and a person wrongly granted owner_tools); a signed-out
-- caller and anon are refused; a client role cannot touch the table, the new columns or the helper; the list door
-- carries no figures; and the shape check keeps figures off a page and a rule set.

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
create temp table zz_stamp (t text);
grant select, insert, update on zz_stamp to anon, authenticated;

-- ── Block 1: fixtures, inside the transaction only ──────────────────────────────────────────────────
do $t$
declare
  v_owner uuid; v_admin_plain uuid; v_admin_wrong uuid; v_plain uuid[]; v_mgrs uuid[];
begin
  select u.id into v_owner from public.users u where u.employee_code = 'TEST-001' limit 1;
  if v_owner is null then raise exception 'REHEARSAL: the owner account (TEST-001) does not exist, so it cannot be tested'; end if;
  if (select count(*) from public.employee_permission_overrides o
        join public.permission_actions pa on pa.id = o.action_id and pa.action_key = 'owner_tools'
       where o.allowed and o.revoked_at is null) <> 1 then
    raise exception 'REHEARSAL: exactly one person must hold owner_tools';
  end if;

  -- as in the first rehearsal: two managers are made administrators INSIDE this transaction (rolled back) so that an
  -- administrator, with or without a stray grant, can be shown to be refused.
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

  -- made-up documents with their own keys (placeholders, not the owner's content)
  insert into public.incentive_owner_docs (doc_key, title, kind, body, payload, sort_order)
  values ('rehearsal-fig-page',      'Rehearsal page',      'page',      '<p>placeholder</p>', null,                           901),
         ('rehearsal-fig-rules',     'Rehearsal rules',     'rules',     null,                 '{"placeholder": true}'::jsonb, 902),
         ('rehearsal-fig-structure', 'Rehearsal structure', 'structure', null,                 '{"placeholder": true}'::jsonb, 903);

  -- the shape check: figures only on a structure page, and only with a time
  begin
    update public.incentive_owner_docs set figures = '{"newTarget": 1}'::jsonb, figures_updated_at = now() where doc_key = 'rehearsal-fig-page';
    raise exception 'REHEARSAL: figures were accepted on a page';
  exception when check_violation then null; end;
  begin
    update public.incentive_owner_docs set figures = '{"newTarget": 1}'::jsonb, figures_updated_at = now() where doc_key = 'rehearsal-fig-rules';
    raise exception 'REHEARSAL: figures were accepted on a rule set';
  exception when check_violation then null; end;
  begin
    update public.incentive_owner_docs set figures = '{"newTarget": 1}'::jsonb where doc_key = 'rehearsal-fig-structure';
    raise exception 'REHEARSAL: figures were accepted without a time';
  exception when check_violation then null; end;
  begin
    update public.incentive_owner_docs set figures = '[1]'::jsonb, figures_updated_at = now() where doc_key = 'rehearsal-fig-structure';
    raise exception 'REHEARSAL: figures that are not an object were accepted';
  exception when check_violation then null; end;
  if exists (select 1 from public.incentive_owner_docs where figures is not null or figures_updated_at is not null) then
    raise exception 'REHEARSAL: the checks above left figures behind';
  end if;
end $t$;

-- ── Block 2: the owner account (the ONLY allowed caller) ────────────────────────────────────────────
set local role authenticated;

do $t$
declare
  c zz_ctx%rowtype; v_res jsonb; v_doc jsonb; v_first text; v_second text; v_list jsonb;
  v_ok constant jsonb := '{"newTarget": 123, "newFixed": 456, "oldFixed": 12, "deduction": 3, "flatBp": 111, "stepBp": 222,
                           "stepAbove": 789, "caps": [1, 2, 3, 4, 5], "bandFrom": [0, 10, 20, 30, 40], "teamRateBp": 33,
                           "teamCapPerOrder": 44, "teamJuniorMin": 55, "oldTarget": 66, "oldRatesBp": {"type_a": 100, "type_b": 50}}';
begin
  select * into c from zz_ctx;
  perform set_config('request.jwt.claims', json_build_object('sub', c.owner, 'role', 'authenticated')::text, true);

  -- nothing saved yet: the read door says so
  v_doc := public.incentive_owner_doc_read('rehearsal-fig-structure');
  if (v_doc -> 'figures') <> 'null'::jsonb or (v_doc -> 'figures_updated_at') <> 'null'::jsonb then
    raise exception 'REHEARSAL: a page with nothing saved must read back null figures, got %', v_doc;
  end if;

  -- a first save (expected null) works and returns the time
  v_res := public.incentive_owner_figures_save('rehearsal-fig-structure', v_ok, null);
  v_first := v_res ->> 'figures_updated_at';
  if v_first is null then raise exception 'REHEARSAL: the save did not return a time: %', v_res; end if;
  v_doc := public.incentive_owner_doc_read('rehearsal-fig-structure');
  if (v_doc -> 'figures') <> v_ok then raise exception 'REHEARSAL: the figures did not come back as saved: %', v_doc; end if;
  if v_doc ->> 'figures_updated_at' <> v_first then raise exception 'REHEARSAL: the read door shows another time (% vs %)', v_doc ->> 'figures_updated_at', v_first; end if;
  -- the page's own content is untouched by a save
  if (v_doc -> 'payload' ->> 'placeholder') <> 'true' then raise exception 'REHEARSAL: a save changed the page content'; end if;

  -- a second save from a page opened BEFORE the first one is refused; one opened after it works
  perform public.zz_expect(format('select public.incentive_owner_figures_save(%L, %L::jsonb, null)', 'rehearsal-fig-structure', v_ok::text), 'INCENTIVE_FIGURES_STALE');
  perform public.zz_expect(format('select public.incentive_owner_figures_save(%L, %L::jsonb, %L::timestamptz - interval ''1 second'')', 'rehearsal-fig-structure', v_ok::text, v_first), 'INCENTIVE_FIGURES_STALE');
  v_res := public.incentive_owner_figures_save('rehearsal-fig-structure', '{"newTarget": 999}'::jsonb, v_first::timestamptz);
  v_second := v_res ->> 'figures_updated_at';
  if v_second::timestamptz <= v_first::timestamptz then raise exception 'REHEARSAL: the second save did not move the time on'; end if;
  v_doc := public.incentive_owner_doc_read('rehearsal-fig-structure');
  if (v_doc -> 'figures') <> '{"newTarget": 999}'::jsonb then raise exception 'REHEARSAL: the second save did not replace the figures: %', v_doc; end if;

  -- the list door carries no figures
  v_list := public.incentive_owner_docs_list();
  if v_list::text like '%newTarget%' or v_list::text like '%figures%' then raise exception 'REHEARSAL: the list must not carry figures'; end if;
  if not (v_list::text like '%rehearsal-fig-structure%') then raise exception 'REHEARSAL: the list lost the fixture page'; end if;

  -- refusals for the owner: the figures themselves
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"hack": 1}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": -1}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": 1.5}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": "5"}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"flatBp": 10001}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": 1000000000001}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"caps": [1, "x"]}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"caps": 5}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"caps": [1,2,3,4,5,6,7,8,9,10,11,12,13]}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"oldRatesBp": {"Bad Key": 1}}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"oldRatesBp": {"a": 10001}}''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''[1]''::jsonb, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', null, ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', jsonb_build_object(''oldRatesBp'', repeat(''x'', 5000)), ' || quote_literal(v_second) || '::timestamptz)', 'INCENTIVE_FIGURES_INVALID');

  -- refusals for the owner: the page
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-page'', ''{"newTarget": 1}''::jsonb, null)', 'INCENTIVE_OWNER_DOC_NOT_FOUND');
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-rules'', ''{"newTarget": 1}''::jsonb, null)', 'INCENTIVE_OWNER_DOC_NOT_FOUND');
  perform public.zz_expect('select public.incentive_owner_figures_save(''no-such-page'', ''{"newTarget": 1}''::jsonb, null)', 'INCENTIVE_OWNER_DOC_NOT_FOUND');

  -- nothing the refusals tried changed the saved figures
  v_doc := public.incentive_owner_doc_read('rehearsal-fig-structure');
  if (v_doc -> 'figures') <> '{"newTarget": 999}'::jsonb or v_doc ->> 'figures_updated_at' <> v_second then
    raise exception 'REHEARSAL: a refused save changed the figures: %', v_doc;
  end if;
  insert into zz_stamp values (v_second);

  -- the helper is internal even for the owner
  perform public.zz_expect('select public.incentive_owner_figure_ok(''1''::jsonb, 5)', 'permission denied');
end $t$;

-- ── Block 3: everybody else is refused with the same refusal ────────────────────────────────────────
do $t$
declare
  c zz_ctx%rowtype; who uuid; label text; v_stamp text;
begin
  select * into c from zz_ctx;
  select t into v_stamp from zz_stamp limit 1;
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
    perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": 1}''::jsonb, ' || quote_literal(v_stamp) || '::timestamptz)', 'INCENTIVE_FORBIDDEN');
    -- a page that does not exist reveals nothing more than one that does
    perform public.zz_expect('select public.incentive_owner_figures_save(''no-such-page'', ''{"newTarget": 1}''::jsonb, null)', 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect('select public.incentive_owner_doc_read(''rehearsal-fig-structure'')', 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect('select public.incentive_owner_figure_ok(''1''::jsonb, 5)', 'permission denied');
    perform public.zz_expect('select figures from public.incentive_owner_docs', 'permission denied');
    perform public.zz_expect('update public.incentive_owner_docs set figures = ''{}''::jsonb', 'permission denied');
  end loop;

  -- signed out
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": 1}''::jsonb, null)', 'INCENTIVE_UNAUTHENTICATED');
end $t$;

-- ── Block 4: anon ───────────────────────────────────────────────────────────────────────────────────
set local role anon;
do $t$
begin
  perform public.zz_expect('select public.incentive_owner_figures_save(''rehearsal-fig-structure'', ''{"newTarget": 1}''::jsonb, null)', 'permission denied');
  perform public.zz_expect('select public.incentive_owner_figure_ok(''1''::jsonb, 5)', 'permission denied');
  perform public.zz_expect('select figures from public.incentive_owner_docs', 'permission denied');
end $t$;

reset role;
drop function public.zz_expect(text, text);
select 'REHEARSAL OK' as result, coalesce((select string_agg(note, ' | ') from zz_notes), 'every optional check ran') as notes;
