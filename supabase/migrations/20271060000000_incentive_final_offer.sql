-- Incentives, final offers (2 of 2): the owner LOCKS a structure page as a person's final offer, that person ACCEPTS
-- it signed in as themselves, and both see the history: every version, who locked and accepted it, when, what changed.
--
-- The repository is public, so this migration holds STRUCTURE ONLY: no figure, no person's name.
--
-- HOW IT WORKS
--   incentive_offer_versions   one row per version, a full COPY of the page (words, figures, rule set) taken at the
--     moment of locking, so nothing done later to the page can change what was offered or accepted. version 0 is the
--     page as it was shared before final offers existed (copied here once from the store, so the history starts with
--     it); final offers are 1, 2, 3... A locked row can never be edited or deleted, by anybody: a trigger allows one
--     change only, the acceptance, once.
--   The person reads their latest final offer instead of the owner's working page, as soon as one is locked. An
--     accepted offer stays readable to them even if the owner stops sharing; one not yet accepted is withdrawn by that.
--   Changing an accepted offer means locking a new version, which must be accepted again. Older versions stay.
--
-- WHO
--   Lock, and read the owner's state: the owner only (incentive_assert_owner()). Accept: only the person the version is
--   for, only the newest version, only once (incentive_offer_pending() is the ONE answer to "who must act", used by
--   the accept door, the person's page and the Modules card). Read one version: the owner, or that person.
--
-- for_you_bundle is re-created as in 20271047000000 with one more part, 'incentive_offer' (no extra request on /modules).
--
-- ROLLBACK
--   re-run 20271047000000 (for_you_bundle) and section 3 of 20271046000000 (incentive_my_offer);
--   drop function public.incentive_offer_for_you(), public.incentive_offer_accept(uuid, text),
--     public.incentive_offer_version_read(uuid), public.incentive_offer_lock(text, text, jsonb, timestamptz, timestamptz),
--     public.incentive_owner_offer_state(text), public.incentive_offer_history(text, uuid, boolean),
--     public.incentive_offer_pending(uuid), public.incentive_offer_rules();
--   drop table public.incentive_offer_versions; drop function public.incentive_offer_versions_guard();
--   (dropping the table destroys the acceptance record: export it first.)

do $dep$
begin
  if to_regclass('public.incentive_owner_docs') is null
     or to_regprocedure('public.incentive_assert_owner()') is null
     or to_regprocedure('public.incentive_my_offer()') is null
     or to_regprocedure('public.for_you_bundle(text[], uuid, text[])') is null
     or not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                     where t.typname = 'notification_type' and e.enumlabel = 'incentive_offer_accepted') then
    raise exception 'DEPENDENCY MISSING: 20271046000000, 20271047000000 and 20271059000000 must be applied first';
  end if;
end $dep$;


-- ═══ 1. The versions, closed to every client role and unchangeable ══════════════════════════════════════

create table public.incentive_offer_versions (
  id            uuid        primary key default gen_random_uuid(),
  doc_key       text        not null references public.incentive_owner_docs(doc_key) on delete restrict,
  user_id       uuid        not null references public.users(id) on delete restrict,
  version       integer     not null check (version >= 0),
  title         text        not null,
  payload       jsonb       not null,
  figures       jsonb,
  rules         jsonb       not null,
  note          text        check (note is null or length(note) <= 500),
  changes       jsonb       not null default '[]'::jsonb check (jsonb_typeof(changes) = 'array'),
  locked_by     uuid        references public.users(id) on delete restrict,
  locked_at     timestamptz not null default now(),
  accepted_at   timestamptz,
  accepted_by   uuid        references public.users(id) on delete restrict,
  accepted_name text,
  constraint incentive_offer_versions_one_number unique (doc_key, user_id, version),
  -- accepted by the person it is for, with their typed name, or not at all; the page shared earlier was never up for acceptance
  constraint incentive_offer_versions_acceptance check (
    (accepted_at is null and accepted_by is null and accepted_name is null)
    or (version > 0 and accepted_at is not null and accepted_by = user_id and length(btrim(accepted_name)) between 2 and 120))
);
create index incentive_offer_versions_person on public.incentive_offer_versions (user_id, version desc);

alter table public.incentive_offer_versions enable row level security;
revoke all on public.incentive_offer_versions from public, anon, authenticated;

create or replace function public.incentive_offer_versions_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'INCENTIVE_OFFER_LOCKED: an offer version is never deleted' using errcode = '23001';
  end if;
  if old.accepted_at is not null or new.accepted_at is null
     or (to_jsonb(new) - 'accepted_at' - 'accepted_by' - 'accepted_name')
        is distinct from (to_jsonb(old) - 'accepted_at' - 'accepted_by' - 'accepted_name') then
    raise exception 'INCENTIVE_OFFER_LOCKED: a locked offer cannot be changed' using errcode = '23001';
  end if;
  return new;
end;
$fn$;
revoke all on function public.incentive_offer_versions_guard() from public, anon, authenticated;

create trigger incentive_offer_versions_guard
  before update or delete on public.incentive_offer_versions
  for each row execute function public.incentive_offer_versions_guard();
create trigger incentive_offer_versions_no_truncate
  before truncate on public.incentive_offer_versions
  for each statement execute function public.incentive_offer_versions_guard();


-- ═══ 2. Internal helpers (no client grant) ══════════════════════════════════════════════════════════════

-- The shared rule set as a person may have it: without the calculator's own pay figures and sample months.
create or replace function public.incentive_offer_rules()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select jsonb_set(r.payload - 'samples' - 'start', '{pay}', '{"oldFixed": 0, "newGross": 0, "deduction": 0}'::jsonb)
    from public.incentive_owner_docs r
   where r.doc_key = 'senior-calculator' and r.kind = 'rules'
$fn$;

-- The one version a person still has to accept, or null: the newest final offer of the page shared with them, not accepted.
create or replace function public.incentive_offer_pending(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select v.id
    from public.incentive_owner_docs d
    join lateral (select x.id, x.accepted_at from public.incentive_offer_versions x
                   where x.doc_key = d.doc_key and x.user_id = p_user and x.version > 0
                   order by x.version desc limit 1) v on true
   where d.shared_with = p_user and v.accepted_at is null
$fn$;

-- Every version of one page for one person, newest first, without the pages themselves. p_open_only: only what that
-- person may open (a version withdrawn before it was accepted is the owner's to see, not theirs).
create or replace function public.incentive_offer_history(p_key text, p_user uuid, p_open_only boolean)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'version', v.version, 'note', v.note, 'changes', v.changes,
           'locked_at', v.locked_at, 'locked_by_name', l.full_name,
           'accepted_at', v.accepted_at, 'accepted_name', v.accepted_name, 'accepted_by_name', a.full_name)
         order by v.version desc), '[]'::jsonb)
    from public.incentive_offer_versions v
    left join public.users l on l.id = v.locked_by
    left join public.users a on a.id = v.accepted_by
   where v.doc_key = p_key and v.user_id = p_user
     and (not p_open_only or v.accepted_at is not null
          or exists (select 1 from public.incentive_owner_docs d where d.doc_key = p_key and d.shared_with = p_user))
$fn$;

revoke all on function public.incentive_offer_rules()             from public, anon, authenticated;
revoke all on function public.incentive_offer_pending(uuid)       from public, anon, authenticated;
revoke all on function public.incentive_offer_history(text, uuid, boolean) from public, anon, authenticated;


-- ═══ 3. The owner's doors ═══════════════════════════════════════════════════════════════════════════════

-- Where one page stands: its history with the person it is shared with (or was last offered to), the newest copy (to work out what changed),
-- and whether the working page still equals that copy.
create or replace function public.incentive_owner_offer_state(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
  v_doc   public.incentive_owner_docs%rowtype;
  v_who   uuid;
  v_last  public.incentive_offer_versions%rowtype;
begin
  select * into v_doc from public.incentive_owner_docs d where d.doc_key = p_key and d.kind = 'structure';
  if not found then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  v_who := coalesce(v_doc.shared_with,
    (select v.user_id from public.incentive_offer_versions v where v.doc_key = p_key order by v.locked_at desc limit 1));
  select * into v_last from public.incentive_offer_versions v
   where v.doc_key = p_key and v.user_id = v_who order by v.version desc limit 1;
  return jsonb_build_object(
    'history', public.incentive_offer_history(p_key, v_who, false),
    'last', case when v_last.id is null then null else jsonb_build_object(
      'version', v_last.version, 'payload', v_last.payload, 'figures', v_last.figures, 'rules', v_last.rules) end,
    'same', v_last.id is not null and v_last.version > 0
      and v_last.title = v_doc.title and v_last.payload = v_doc.payload
      and v_last.figures is not distinct from v_doc.figures and v_last.rules = public.incentive_offer_rules());
end;
$fn$;

-- Lock the working page, exactly as the owner is looking at it, as the next final offer for the person it is shared with.
create or replace function public.incentive_offer_lock(
  p_key text, p_note text, p_changes jsonb, p_page_at timestamptz, p_figures_at timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
  v_doc   public.incentive_owner_docs%rowtype;
  v_last  public.incentive_offer_versions%rowtype;
  v_rules jsonb := public.incentive_offer_rules();
  v_note  text := nullif(btrim(p_note), '');
  v_c     jsonb;
  v_new   public.incentive_offer_versions%rowtype;
begin
  select * into v_doc from public.incentive_owner_docs d where d.doc_key = p_key and d.kind = 'structure' for update;
  if not found then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  if v_doc.shared_with is null or v_rules is null then
    raise exception 'INCENTIVE_OFFER_NOT_SHARED: share the page with the person first' using errcode = '22023';
  end if;
  if v_doc.updated_at is distinct from p_page_at or v_doc.figures_updated_at is distinct from p_figures_at then
    raise exception 'INCENTIVE_OFFER_STALE: the page changed since it was opened' using errcode = '40001';
  end if;

  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 60 or length(coalesce(v_note, '')) > 500 then
    raise exception 'INCENTIVE_OFFER_INVALID: the change list is not in the right shape' using errcode = '22023';
  end if;
  for v_c in select x from jsonb_array_elements(p_changes) x loop
    if jsonb_typeof(v_c) <> 'object'
       or jsonb_typeof(v_c -> 'label') is distinct from 'string' or jsonb_typeof(v_c -> 'from') is distinct from 'string' or jsonb_typeof(v_c -> 'to') is distinct from 'string'
       or (select count(*) from jsonb_object_keys(v_c)) <> 3 or length(v_c::text) > 4000 then
      raise exception 'INCENTIVE_OFFER_INVALID: a change is a label, what it was and what it is' using errcode = '22023';
    end if;
  end loop;

  select * into v_last from public.incentive_offer_versions v
   where v.doc_key = p_key and v.user_id = v_doc.shared_with order by v.version desc limit 1;
  if v_last.id is not null and v_last.version > 0
     and v_last.title = v_doc.title and v_last.payload = v_doc.payload
     and v_last.figures is not distinct from v_doc.figures and v_last.rules = v_rules then
    raise exception 'INCENTIVE_OFFER_SAME: nothing changed since the last version' using errcode = '22023';
  end if;
  if v_last.id is not null and v_note is null and jsonb_array_length(p_changes) = 0 then
    raise exception 'INCENTIVE_OFFER_NOTE: say in a line what changed' using errcode = '22023';
  end if;

  insert into public.incentive_offer_versions
    (doc_key, user_id, version, title, payload, figures, rules, note, changes, locked_by, locked_at)
  values (p_key, v_doc.shared_with, coalesce(v_last.version, 0) + 1, v_doc.title, v_doc.payload, v_doc.figures, v_rules,
          v_note, p_changes, v_actor, clock_timestamp())
  returning * into v_new;

  begin
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (v_new.user_id, null, null, 'incentive_offer_ready'::notification_type,
            'Your final offer is ready', 'Please read it and accept it on your Salary and Incentive page.', true);
  exception when others then
    raise warning 'incentive_offer_lock notice failed: %', sqlerrm; -- a notice never undoes the lock
  end;

  return jsonb_build_object('id', v_new.id, 'version', v_new.version, 'locked_at', v_new.locked_at);
end;
$fn$;


-- ═══ 4. The person's doors ══════════════════════════════════════════════════════════════════════════════

-- Their own page: the newest final offer when there is one, else the page as shared.
create or replace function public.incentive_my_offer()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_me  uuid := auth.uid();
  v_doc public.incentive_owner_docs%rowtype;
  v_ver public.incentive_offer_versions%rowtype;
begin
  if v_me is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  if not exists (select 1 from public.users u where u.id = v_me and u.is_active) then
    return null;
  end if;

  select v.* into v_ver
    from public.incentive_offer_versions v
    join public.incentive_owner_docs d on d.doc_key = v.doc_key
   where v.user_id = v_me and v.version > 0
     and (v.accepted_at is not null or d.shared_with = v_me)
   order by v.locked_at desc limit 1;
  if v_ver.id is not null then
    return jsonb_build_object(
      'title', v_ver.title, 'payload', v_ver.payload, 'figures', v_ver.figures, 'rules', v_ver.rules,
      'updated_at', v_ver.locked_at, 'shared_at', v_ver.locked_at,
      'version_id', v_ver.id, 'version', v_ver.version,
      'can_accept', coalesce(public.incentive_offer_pending(v_me) = v_ver.id, false),
      'history', public.incentive_offer_history(v_ver.doc_key, v_me, true));
  end if;

  select * into v_doc from public.incentive_owner_docs d where d.shared_with = v_me and d.kind = 'structure';
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'title', v_doc.title, 'payload', v_doc.payload, 'figures', v_doc.figures,
    'updated_at', v_doc.updated_at, 'shared_at', v_doc.shared_at, 'rules', public.incentive_offer_rules());
end;
$fn$;

-- Accept the version that was read. Refused when a newer one was locked meanwhile, or it is somebody else's.
create or replace function public.incentive_offer_accept(p_version uuid, p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_me   uuid := auth.uid();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_key  text;
  v_ver  public.incentive_offer_versions%rowtype;
begin
  if v_me is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  if not exists (select 1 from public.users u where u.id = v_me and u.is_active) then
    raise exception 'INCENTIVE_FORBIDDEN: this account is not active' using errcode = '42501';
  end if;
  if length(v_name) not between 2 and 120 then
    raise exception 'INCENTIVE_OFFER_NAME: type your full name' using errcode = '22023';
  end if;
  -- the page row is the lock the owner's door also takes, so a new version cannot appear between the check and the write
  select d.doc_key into v_key from public.incentive_owner_docs d where d.shared_with = v_me and d.kind = 'structure' for update;
  if v_key is null or p_version is null or public.incentive_offer_pending(v_me) is distinct from p_version then
    raise exception 'INCENTIVE_OFFER_NOT_OPEN: this version is not open for you to accept' using errcode = '40001';
  end if;

  update public.incentive_offer_versions
     set accepted_at = clock_timestamp(), accepted_by = v_me, accepted_name = v_name
   where id = p_version
  returning * into v_ver;

  begin
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select v_ver.locked_by, null, null, 'incentive_offer_accepted'::notification_type,
           format('%s accepted the final offer', coalesce(u.full_name, 'The person')),
           format('Version %s is accepted. The history is on the page.', v_ver.version), true
      from public.users u where u.id = v_me and v_ver.locked_by is not null;
  exception when others then
    raise warning 'incentive_offer_accept notice failed: %', sqlerrm; -- a notice never undoes the acceptance
  end;

  return jsonb_build_object('version', v_ver.version, 'accepted_at', v_ver.accepted_at);
end;
$fn$;

-- One version, as it was: for the person it was made for, or the owner. Anybody else: the same "not there".
create or replace function public.incentive_offer_version_read(p_version uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_me  uuid := auth.uid();
  v_ver public.incentive_offer_versions%rowtype;
begin
  if v_me is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  select v.* into v_ver from public.incentive_offer_versions v
    join public.incentive_owner_docs d on d.doc_key = v.doc_key
   where v.id = p_version
     and exists (select 1 from public.users u where u.id = v_me and u.is_active)
     and (v.user_id is distinct from v_me or v.accepted_at is not null or d.shared_with = v_me);
  if v_ver.id is null then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  if v_ver.user_id <> v_me then
    perform public.incentive_assert_owner();
  end if;
  return jsonb_build_object(
    'title', v_ver.title, 'payload', v_ver.payload, 'figures', v_ver.figures, 'rules', v_ver.rules, 'version', v_ver.version);
end;
$fn$;

-- The Modules card: the person's own offer waiting for their acceptance, or null.
create or replace function public.incentive_offer_for_you()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object('id', v.id, 'version', v.version, 'locked_at', v.locked_at)
    from public.incentive_offer_versions v
   where v.id = public.incentive_offer_pending(auth.uid())
$fn$;

revoke all on function public.incentive_owner_offer_state(text)                                       from public, anon;
revoke all on function public.incentive_offer_lock(text, text, jsonb, timestamptz, timestamptz)       from public, anon;
revoke all on function public.incentive_my_offer()                                                    from public, anon;
revoke all on function public.incentive_offer_accept(uuid, text)                                      from public, anon;
revoke all on function public.incentive_offer_version_read(uuid)                                      from public, anon;
revoke all on function public.incentive_offer_for_you()                                               from public, anon;
grant execute on function public.incentive_owner_offer_state(text)                                    to authenticated;
grant execute on function public.incentive_offer_lock(text, text, jsonb, timestamptz, timestamptz)    to authenticated;
grant execute on function public.incentive_my_offer()                                                 to authenticated;
grant execute on function public.incentive_offer_accept(uuid, text)                                   to authenticated;
grant execute on function public.incentive_offer_version_read(uuid)                                   to authenticated;
grant execute on function public.incentive_offer_for_you()                                            to authenticated;


-- ═══ 5. The Modules column: one more part in the same call (body otherwise as in 20271047000000) ════════

create or replace function public.for_you_bundle(
  p_parts             text[],
  p_choices_user      uuid   default null,
  p_handover_statuses text[] default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_out  jsonb := '{}'::jsonb;
  v_part text;
  v_data jsonb;
begin
  foreach v_part in array coalesce(p_parts, '{}'::text[]) loop
    -- One IF per part (not one CASE): a statement is planned when it first runs, so a missing function only
    -- fails its own part.
    begin
      if v_part = 'modes' then
        select coalesce(jsonb_agg(jsonb_build_object('item_key', s.item_key, 'mode', s.mode)), '[]'::jsonb)
          into v_data from public.for_you_item_settings s;
      elsif v_part = 'choices' then
        select jsonb_build_object('hidden_items', p.hidden_items)
          into v_data from public.user_for_you_preferences p where p.user_id = p_choices_user;
      elsif v_part = 'handovers' then
        v_data := public.finance_handover_list(p_handover_statuses, false, 100, 0, null);
      elsif v_part = 'unclosed' then
        v_data := public.finance_unclosed_funds();
      elsif v_part = 'returned' then
        v_data := public.my_returned_pis();
      elsif v_part = 'flagged' then
        v_data := public.my_flagged_pis();
      elsif v_part = 'hiring_interviews' then
        v_data := public.my_hiring_interviews();
      elsif v_part = 'dispatch_plan' then
        v_data := public.dispatch_plan_for_you();
      elsif v_part = 'incentive_offer' then
        v_data := public.incentive_offer_for_you();
      else
        continue;
      end if;
      v_out := v_out || jsonb_build_object(v_part, jsonb_build_object('data', v_data));
    exception when others then
      null; -- left out: the browser asks for this part on its own
    end;
  end loop;
  return v_out;
end $$;

revoke all on function public.for_you_bundle(text[], uuid, text[]) from public, anon;
grant execute on function public.for_you_bundle(text[], uuid, text[]) to authenticated;


-- ═══ 6. The history starts with what was already shared (a copy inside the database; nothing private is here) ══

insert into public.incentive_offer_versions (doc_key, user_id, version, title, payload, figures, rules, locked_at)
select d.doc_key, d.shared_with, 0, d.title, d.payload, d.figures, public.incentive_offer_rules(), coalesce(d.shared_at, d.updated_at)
  from public.incentive_owner_docs d
 where d.kind = 'structure' and d.shared_with is not null and public.incentive_offer_rules() is not null;


-- ═══ 7. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
declare
  v_fn text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.incentive_offer_versions'::regclass)
     or exists (select 1 from pg_policy where polrelid = 'public.incentive_offer_versions'::regclass)
     or has_table_privilege('anon', 'public.incentive_offer_versions', 'select, insert, update, delete, truncate')
     or has_table_privilege('authenticated', 'public.incentive_offer_versions', 'select, insert, update, delete, truncate') then
    raise exception 'SELF-CHECK: the versions table must be closed: the functions are the only door';
  end if;
  if exists (select 1 from public.incentive_offer_versions where version > 0 or accepted_at is not null) then
    raise exception 'SELF-CHECK: nothing is locked or accepted by a migration';
  end if;
  foreach v_fn in array array[
    'public.incentive_offer_rules()', 'public.incentive_offer_pending(uuid)', 'public.incentive_offer_history(text, uuid, boolean)'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'execute') or has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'SELF-CHECK: % is internal; no client may call it', v_fn;
    end if;
  end loop;
  foreach v_fn in array array[
    'public.incentive_owner_offer_state(text)', 'public.incentive_offer_lock(text, text, jsonb, timestamptz, timestamptz)',
    'public.incentive_my_offer()', 'public.incentive_offer_accept(uuid, text)', 'public.incentive_offer_version_read(uuid)',
    'public.incentive_offer_for_you()'
  ] loop
    if not (select prosecdef from pg_proc where oid = v_fn::regprocedure)
       or not exists (select 1 from pg_proc p, unnest(coalesce(p.proconfig, '{}')) cfg
                       where p.oid = v_fn::regprocedure and cfg like 'search_path=%') then
      raise exception 'SELF-CHECK: % must be SECURITY DEFINER with a pinned search_path', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'SELF-CHECK: % is for signed-in people only', v_fn;
    end if;
  end loop;
  foreach v_fn in array array[
    'public.incentive_owner_offer_state(text)', 'public.incentive_offer_lock(text, text, jsonb, timestamptz, timestamptz)',
    'public.incentive_offer_version_read(uuid)'
  ] loop
    if pg_get_functiondef(v_fn::regprocedure) not like '%incentive_assert_owner()%' then
      raise exception 'SELF-CHECK: % must ask the owner lock', v_fn;
    end if;
  end loop;
  if (select prosecdef from pg_proc where oid = 'public.for_you_bundle(text[], uuid, text[])'::regprocedure)
     or has_function_privilege('anon', 'public.for_you_bundle(text[], uuid, text[])', 'execute') then
    raise exception 'SELF-CHECK: for_you_bundle runs as the caller, for signed-in people only';
  end if;
end $check$;
