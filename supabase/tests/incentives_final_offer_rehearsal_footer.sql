-- Rehearsal checks for final offers (20271059000000 + 20271060000000). Made-up content only; everything is rolled back.
--
-- HOW TO USE against the real schema: join both migrations and this file between begin and rollback
-- (scripts/dev/rehearse-migration.mjs), then supabase db query --linked --file <out.sql>. The last row must be
-- REHEARSAL OK. In ONE transaction Postgres refuses to write the two new notice types, so the notes then say the
-- notices were not proven; on a database where 20271059000000 is already committed they are.
-- It proves: lock, re-lock, accept, history, withdrawal; and every refusal (stale, same, no note, bad changes, not shared,
-- somebody else's version, an old version, twice, no name, not the owner, signed out, anon, direct table use, edit, delete).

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
create function public.zz_be(p_user uuid) returns void language sql as
  $$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;
grant execute on function public.zz_be(uuid) to authenticated;

create temp table zz_ctx (owner uuid, person uuid, other uuid, v1 uuid, v2 uuid);
grant select, update on zz_ctx to authenticated, anon;

do $t$
declare v_owner uuid; v_p uuid[];
begin
  select u.id into v_owner from public.users u where u.employee_code = 'TEST-001' limit 1;
  v_p := array(select u.id from public.users u where u.is_active and u.role = 'member' and u.id <> v_owner
                 and not exists (select 1 from public.incentive_owner_docs d where d.shared_with = u.id) order by u.id limit 2);
  if v_owner is null or cardinality(v_p) < 2 then raise exception 'REHEARSAL: need the owner account and two ordinary people'; end if;
  if (select count(*) from public.incentive_offer_versions) <> (select count(*) from public.incentive_owner_docs where shared_with is not null) then
    raise exception 'REHEARSAL: every page already shared must have its version 0, and nothing else';
  end if;
  insert into zz_ctx (owner, person, other) values (v_owner, v_p[1], v_p[2]);
  insert into public.incentive_owner_docs (doc_key, title, kind, payload, sort_order)
  values ('rehearsal-offer', 'Rehearsal offer', 'structure', '{"n": 1}'::jsonb, 990);
end $t$;

set local role authenticated;

do $t$
declare
  c zz_ctx%rowtype; s jsonb; r jsonb; o jsonb;
  v_changes constant jsonb := '[{"label": "A", "from": "1", "to": "2"}]';
  v_lock constant text := 'select public.incentive_offer_lock(''rehearsal-offer'', %L, %L::jsonb, (public.incentive_owner_doc_read(''rehearsal-offer'')->>''updated_at'')::timestamptz, null)';
begin
  select * into c from zz_ctx;

  -- not shared, then not the owner
  perform public.zz_be(c.owner);
  perform public.zz_expect(format(v_lock, 'n', v_changes), 'INCENTIVE_OFFER_NOT_SHARED');
  perform public.incentive_owner_doc_share('rehearsal-offer', c.person);
  perform public.zz_be(c.person);
  perform public.zz_expect('select public.incentive_owner_offer_state(''rehearsal-offer'')', 'INCENTIVE_FORBIDDEN');
  perform public.zz_expect('select public.incentive_offer_lock(''rehearsal-offer'', ''n'', ''[]'', now(), null)', 'INCENTIVE_FORBIDDEN');
  o := public.incentive_my_offer();
  if o ? 'version_id' or o->>'title' <> 'Rehearsal offer' then raise exception 'REHEARSAL: before a lock the shared page is served as before: %', o; end if;
  if public.incentive_offer_for_you() is not null then raise exception 'REHEARSAL: no card before a lock'; end if;
  perform public.zz_expect('select public.incentive_offer_accept(null, ''Some Name'')', 'INCENTIVE_OFFER_NOT_OPEN');

  -- the lock's refusals, then the first lock
  perform public.zz_be(c.owner);
  s := public.incentive_owner_offer_state('rehearsal-offer');
  if s->'history' <> '[]'::jsonb or (s->>'same')::boolean then raise exception 'REHEARSAL: nothing is locked yet: %', s; end if;
  perform public.zz_expect('select public.incentive_offer_lock(''rehearsal-offer'', ''n'', ''[]'', ''2000-01-01'', null)', 'INCENTIVE_OFFER_STALE');
  perform public.zz_expect(format(v_lock, 'n', '[{"label": "A"}]'), 'INCENTIVE_OFFER_INVALID');
  perform public.zz_expect(format(v_lock, 'n', '{}'), 'INCENTIVE_OFFER_INVALID');
  perform public.zz_expect('select public.incentive_offer_lock(''no-such'', ''n'', ''[]'', now(), null)', 'INCENTIVE_OWNER_DOC_NOT_FOUND');
  execute format(v_lock, null, '[]') into r;
  update zz_ctx set v1 = (r->>'id')::uuid;
  if (r->>'version')::int <> 1 or not (public.incentive_owner_offer_state('rehearsal-offer')->>'same')::boolean then raise exception 'REHEARSAL: version 1 equals the page: %', r; end if;
  perform public.zz_expect(format(v_lock, 'n', v_changes), 'INCENTIVE_OFFER_SAME');
end $t$;

-- the owner changes the page: the person keeps seeing version 1
reset role;
update public.incentive_owner_docs set payload = '{"n": 2}'::jsonb, updated_at = clock_timestamp() where doc_key = 'rehearsal-offer';
set local role authenticated;

do $t$
declare
  c zz_ctx%rowtype; r jsonb; o jsonb;
  v_lock constant text := 'select public.incentive_offer_lock(''rehearsal-offer'', %L, %L::jsonb, (public.incentive_owner_doc_read(''rehearsal-offer'')->>''updated_at'')::timestamptz, null)';
begin
  select * into c from zz_ctx;
  perform public.zz_be(c.person);
  o := public.incentive_my_offer();
  if o->'payload' <> '{"n": 1}'::jsonb or not (o->>'can_accept')::boolean then raise exception 'REHEARSAL: the locked copy must not follow the page: %', o; end if;
  if (public.incentive_offer_for_you()->>'id')::uuid <> c.v1 then raise exception 'REHEARSAL: the card points at the pending version'; end if;

  perform public.zz_be(c.owner);
  perform public.zz_expect(format(v_lock, '  ', '[]'), 'INCENTIVE_OFFER_NOTE');
  execute format(v_lock, 'Second', '[{"label": "A", "from": "1", "to": "2"}]') into r;
  update zz_ctx set v2 = (r->>'id')::uuid returning * into c;

  -- somebody else, an old version, no name
  perform public.zz_be(c.other);
  perform public.zz_expect(format('select public.incentive_offer_accept(%L, ''Other Person'')', c.v2), 'INCENTIVE_OFFER_NOT_OPEN');
  perform public.zz_expect(format('select public.incentive_offer_version_read(%L)', c.v2), 'INCENTIVE_FORBIDDEN');
  if public.incentive_my_offer() is not null or public.incentive_offer_for_you() is not null then raise exception 'REHEARSAL: another person sees nothing'; end if;
  perform public.zz_be(c.owner);
  perform public.zz_expect(format('select public.incentive_offer_accept(%L, ''The Owner'')', c.v2), 'INCENTIVE_OFFER_NOT_OPEN');
  perform public.zz_be(c.person);
  perform public.zz_expect(format('select public.incentive_offer_accept(%L, ''Some Name'')', c.v1), 'INCENTIVE_OFFER_NOT_OPEN');
  perform public.zz_expect(format('select public.incentive_offer_accept(%L, ''  '')', c.v2), 'INCENTIVE_OFFER_NAME');

  r := public.incentive_offer_accept(c.v2, '  Some   Name ');
  if (r->>'version')::int <> 2 then raise exception 'REHEARSAL: version 2 is accepted: %', r; end if;
  perform public.zz_expect(format('select public.incentive_offer_accept(%L, ''Some Name'')', c.v2), 'INCENTIVE_OFFER_NOT_OPEN');
  o := public.incentive_my_offer();
  if (o->>'can_accept')::boolean or jsonb_array_length(o->'history') <> 2
     or o->'history'->0->>'accepted_name' <> 'Some Name' or o->'history'->0->>'note' <> 'Second'
     or o->'history'->1->>'accepted_at' is not null then raise exception 'REHEARSAL: the history is wrong: %', o->'history'; end if;
  if public.incentive_offer_for_you() is not null then raise exception 'REHEARSAL: the card leaves on acceptance'; end if;
  if public.for_you_bundle(array['incentive_offer'])->'incentive_offer' <> '{"data": null}'::jsonb then raise exception 'REHEARSAL: the bundle answers the part'; end if;
  if public.incentive_offer_version_read(c.v1)->'payload' <> '{"n": 1}'::jsonb then raise exception 'REHEARSAL: an earlier version stays readable'; end if;

  -- direct use of the table and the helpers
  perform public.zz_expect('select 1 from public.incentive_offer_versions', 'permission denied');
  perform public.zz_expect('update public.incentive_offer_versions set note = null', 'permission denied');
  perform public.zz_expect('select public.incentive_offer_history(''x'', null, false)', 'permission denied');

  -- sharing stops: the accepted version stays with them, the unaccepted one does not
  perform public.zz_be(c.owner);
  perform public.incentive_owner_doc_share('rehearsal-offer', null);
  perform public.zz_be(c.person);
  o := public.incentive_my_offer();
  if (o->>'version')::int <> 2 or jsonb_array_length(o->'history') <> 1 then raise exception 'REHEARSAL: only the accepted version stays: %', o; end if;
  perform public.zz_expect(format('select public.incentive_offer_version_read(%L)', c.v1), 'INCENTIVE_OWNER_DOC_NOT_FOUND');

  perform set_config('request.jwt.claims', '{"role": "authenticated"}', true);
  perform public.zz_expect('select public.incentive_my_offer()', 'INCENTIVE_UNAUTHENTICATED');
  perform public.zz_expect(format('select public.incentive_offer_accept(%L, ''Some Name'')', c.v2), 'INCENTIVE_UNAUTHENTICATED');
end $t$;

set local role anon;
select public.zz_expect('select public.incentive_my_offer()', 'permission denied');
select public.zz_expect('select public.incentive_offer_for_you()', 'permission denied');
reset role;

-- nobody, not even the database owner, edits or deletes a locked version
select public.zz_expect('update public.incentive_offer_versions set payload = ''{}''', 'INCENTIVE_OFFER_LOCKED');
select public.zz_expect('update public.incentive_offer_versions set accepted_at = null, accepted_by = null, accepted_name = null where accepted_at is not null', 'INCENTIVE_OFFER_LOCKED');
select public.zz_expect('delete from public.incentive_offer_versions', 'INCENTIVE_OFFER_LOCKED');
select public.zz_expect('truncate public.incentive_offer_versions', 'INCENTIVE_OFFER_LOCKED');

drop function public.zz_expect(text, text);
drop function public.zz_be(uuid);
select 'REHEARSAL OK' as result,
       (select count(*) from public.notifications n, zz_ctx c
         where n.type::text like 'incentive_offer_%' and n.user_id in (c.owner, c.person)) as notices; -- 3 when the types were committed first
