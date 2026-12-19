-- ════════════════════════════════════════════════════════════════════════════
-- 20271039000000 — PI CHANGE CHAIN: A VERSION REPLACED BEFORE OPERATIONS
--                  ANSWERED IT DOES NOT TAKE ITS CHANGES WITH IT
-- ════════════════════════════════════════════════════════════════════════════
--
-- THE BUSINESS RULE (owner, 19 Dec 2026).
--   Sales sent V2 of a confirmed Order's PI and the approver passed it to
--   Operations. Within hours the client asked for more, and V3 followed. V2 was
--   never answered. The newest version was already the only live one (approving
--   V3 supersedes V2's handoff), but two things were lost on the way:
--     * the change list Operations answers compared V3 with V2 only, so the
--       changes V2 had brought, which nobody in Operations had answered,
--       dropped off the list;
--     * nobody told Operations that V2 was closed.
--   NOW: Operations sees every change since the version it last accepted, and
--   the notice for the new version says the earlier one is closed.
--
-- WHAT THIS DOES, AND ONLY THIS:
--
--   §1  order_pi_versions_record_operations_handoff(), re-emitted IN FULL from
--       20270401000000 §1 with ONE change: the reviewer's notice begins with a
--       sentence about the version just replaced when that version was still
--       awaiting an answer, or had been flagged.
--   §2  order_handoff_change_lines(), re-emitted from 20270401000000 §4: the
--       comparison starts from the version Operations last accepted, walking
--       back over replaced versions whose handoff was never accepted, and the
--       answer says which version that is (since_version). When the version
--       just replaced WAS accepted, the answer is the same as before.
--
-- No table, column, row, grant or trigger changes.
--
-- ROLLBACK: re-emit both functions from 20270401000000 (§1 and §4).
-- ════════════════════════════════════════════════════════════════════════════


-- ═══ §1. The notice says the earlier version is closed ═════════════════════

create or replace function public.order_pi_versions_record_operations_handoff()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order        public.orders%rowtype;
  v_prior        public.order_operations_handoffs%rowtype;
  v_configured   uuid;
  v_reviewer     uuid;
  v_unassigned   text;
  v_handoff_id   uuid;
  v_now          timestamptz := now();
  v_approver     text;
  v_alignment    text;
begin
  -- Only the moment a version BECOMES the one in force.
  if new.status <> 'approved' then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.status = 'approved' then
    return null;
  end if;
  -- Idempotent: one handoff per version, whatever path re-runs.
  if exists (select 1 from public.order_operations_handoffs h where h.pi_version_id = new.id) then
    return null;
  end if;

  select * into v_order from public.orders where id = new.order_id;
  if not found then
    return null;
  end if;
  v_alignment := v_order.production_alignment;

  -- WHO THE REVIEWER IS RIGHT NOW — read under a SHARE lock on the one
  -- settings row (see 20261229000000 §6 for why).
  select r.user_id into v_configured
    from public.order_operations_reviewers r
   where r.duty = 'pi_handoff'
     for share;

  -- ADDRESSED ONLY TO SOMEBODY WHO CAN OPEN THIS ORDER, as they are now.
  -- Otherwise the handoff is recorded UNASSIGNED with the reason, and the
  -- administrators are told. Never an admin in the reviewer's place.
  if v_configured is null then
    v_reviewer := null;
    v_unassigned := 'no_reviewer';
  elsif not exists (
    select 1 from public.users u
    where u.id = v_configured and u.is_active and coalesce(u.is_deleted, false) = false
  ) then
    v_reviewer := null;
    v_unassigned := 'reviewer_inactive';
  elsif not public.operations_reviewer_can_open_order(v_configured, new.order_id) then
    v_reviewer := null;
    v_unassigned := 'reviewer_cannot_open_order';
  else
    v_reviewer := v_configured;
    v_unassigned := null;
  end if;

  -- The earlier version's handoff, whatever it decided, is now history.
  update public.order_operations_handoffs
     set superseded_at = v_now,
         superseded_by_version_id = new.id
   where order_id = new.order_id
     and superseded_at is null
  returning * into v_prior;

  insert into public.order_operations_handoffs (
    order_id, pi_version_id, submission_id, version_number,
    approved_by, approved_at,
    assigned_to, assigned_at, unassigned_reason,
    production_alignment_at_approval, prior_handoff_status
  ) values (
    new.order_id, new.id, new.submission_id, new.version_number,
    new.decided_by, coalesce(new.decided_at, v_now),
    v_reviewer, case when v_reviewer is null then null else v_now end, v_unassigned,
    v_alignment, v_prior.status
  )
  returning id into v_handoff_id;

  insert into public.order_activity_log (order_id, actor_id, event_type, payload)
  values (new.order_id, new.decided_by, 'operations_handoff_recorded',
          jsonb_build_object(
            'handoff_id', v_handoff_id,
            'version_id', new.id,
            'version_number', new.version_number,
            'assigned_to', v_reviewer,
            'unassigned_reason', v_unassigned,
            'production_alignment', v_alignment,
            'alignment_kept', v_alignment = 'aligned',
            'superseded_handoff_id', v_prior.id,
            'superseded_handoff_status', v_prior.status,
            'superseded_version_number', v_prior.version_number));

  -- UNASSIGNED IS AN ADMINISTRATOR'S PROBLEM, and they are told at once.
  if v_reviewer is null then
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select u.id, null, new.order_id, 'order_operations_review_requested'::notification_type,
           format('Order %s: PI V%s approved, but no operations reviewer can take it. Assign one in Control Center.',
                  v_order.display_number, new.version_number),
           case v_unassigned
             when 'reviewer_inactive' then 'The configured operations reviewer is no longer an active account.'
             when 'reviewer_cannot_open_order' then 'The configured operations reviewer cannot open this Order. Choose an admin, a member of the operations team, or a holder of orders.view_all.'
             else 'No operations reviewer is configured. Control Center → Operations Handoff.'
           end,
           true
      from public.users u
     where u.role = 'admin' and u.is_active and coalesce(u.is_deleted, false) = false;
  end if;

  -- (20270401000000) NO ALIGNMENT RESET HERE ANY MORE. An Order already being
  -- made stays aligned; Operations answers the changed lines and the approver
  -- decides with the customer. An Order not yet aligned has nothing to reset.

  -- The reviewer hears about it — unless they are the approver.
  if v_reviewer is not null and v_reviewer is distinct from new.decided_by then
    select nullif(btrim(u.full_name), '') into v_approver from public.users u where u.id = new.decided_by;
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (
      v_reviewer, null, new.order_id, 'order_operations_review_requested'::notification_type,
      format('Order %s: PI V%s approved by %s. Awaiting your operations review.',
             v_order.display_number, new.version_number, coalesce(v_approver, 'an administrator')),
      -- (20271039000000) The version just replaced was never accepted: say it is closed.
      case
        when v_prior.status = 'awaiting' then
          format('PI V%s was replaced before you answered it. Ignore V%s: V%s includes its changes. ',
                 v_prior.version_number, v_prior.version_number, new.version_number)
        when v_prior.status = 'clarification_needed' then
          format('PI V%s replaces V%s, which you flagged. ', new.version_number, v_prior.version_number)
        else ''
      end ||
      case
        when v_alignment = 'aligned' then
          format('This Order is already in production and stays aligned. Open your Operations dashboard, look at what changed in V%s, and answer each change: can do, cannot do, or needs discussion.',
                 new.version_number)
        when v_prior.status = 'accepted' then
          format('You accepted PI V%s earlier. Open the Order, review what changed in V%s, then choose Accept for production or Cannot accept.',
                 v_prior.version_number, new.version_number)
        else
          format('Open the Order, review PI V%s, then choose Accept for production or Cannot accept.',
                 new.version_number)
      end,
      true
    );
  end if;

  return null;
end;
$$;

comment on function public.order_pi_versions_record_operations_handoff() is
  'AFTER trigger on order_pi_versions: when a version becomes approved, supersedes the Order''s live handoff (keeping its decision), records a new awaiting handoff for this version addressed to the assigned, active operations reviewer (or unassigned), logs operations_handoff_recorded, and notifies the reviewer once. An Order that is already aligned STAYS aligned (20270401000000): the handoff records production_alignment_at_approval = aligned and Operations answers the changed lines. The notice says so when the version just replaced was never accepted (20271039000000). Idempotent per version.';

revoke execute on function public.order_pi_versions_record_operations_handoff() from public, anon, authenticated;


-- ═══ §2. Changes since the version Operations last accepted ════════════════
--
--   available     = false when no earlier version's content was captured
--                   (older data); the screen then says so.
--   since_version = the version the lines are measured from.
--   unanswered_versions = the versions in between, replaced before Operations
--                   accepted them, whose changes the list therefore carries.

create or replace function public.order_handoff_change_lines(p_handoff_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  h          public.order_operations_handoffs%rowtype;
  v_prior    uuid;
  v_since    integer;
  v_older    uuid;
  v_older_no integer;
  v_skipped  integer[] := array[]::integer[];
  v_old      jsonb;
  v_lines    jsonb;
begin
  select * into h from public.order_operations_handoffs where id = p_handoff_id;
  if not found then
    return jsonb_build_object('available', false, 'lines', '[]'::jsonb);
  end if;
  select v.id, v.version_number into v_prior, v_since
    from public.order_pi_versions v
   where v.order_id = h.order_id and v.superseded_by_version_id = h.pi_version_id
   order by v.version_number desc limit 1;

  -- (20271039000000) BACK TO THE VERSION OPERATIONS LAST ACCEPTED. While the
  -- version we would compare with has a handoff that was never accepted
  -- (still awaiting, or flagged, when it was replaced), step back to the
  -- version IT replaced, as long as that one's content was kept. A version
  -- with no handoff at all (older data) stops the walk, as an accepted one does.
  loop
    exit when v_prior is null
      or not exists (select 1 from public.order_operations_handoffs p
                      where p.pi_version_id = v_prior and p.status <> 'accepted');
    v_older := null;
    select v.id, v.version_number into v_older, v_older_no
      from public.order_pi_versions v
      join public.order_pi_version_contents c on c.version_id = v.id
     where v.order_id = h.order_id and v.superseded_by_version_id = v_prior
       and v.version_number < v_since
     order by v.version_number desc limit 1;
    exit when v_older is null;
    v_skipped := v_skipped || v_since;
    v_prior := v_older;
    v_since := v_older_no;
  end loop;

  select c.content into v_old from public.order_pi_version_contents c where c.version_id = v_prior;
  if v_old is null or h.version_number < 2 then
    return jsonb_build_object('available', false, 'lines', '[]'::jsonb);
  end if;

  v_lines := public.order_pi_diff_lines(v_old, public.order_pi_content_of(h.submission_id));

  select coalesce(jsonb_agg(
           l || case when a.id is null then '{}'::jsonb
                     else jsonb_build_object('answer', jsonb_build_object(
                            'decision', a.decision, 'note', a.note, 'answered_at', a.answered_at)) end
           order by ord), '[]'::jsonb)
    into v_lines
    from jsonb_array_elements(v_lines) with ordinality as t(l, ord)
    left join public.order_pi_change_answers a
           on a.handoff_id = p_handoff_id and a.line_key = t.l ->> 'key';

  return jsonb_build_object('available', true, 'lines', v_lines, 'since_version', v_since,
                            'unanswered_versions', to_jsonb(v_skipped));
end;
$$;

comment on function public.order_handoff_change_lines(uuid) is
  'The changed lines of ONE handoff''s version against the version Operations last accepted (walking back over replaced versions whose handoff was never accepted), each carrying the answer already given. since_version names the version compared with, unanswered_versions the replaced ones in between. Internal: callers check visibility first. 20270401000000, 20271039000000.';

revoke execute on function public.order_handoff_change_lines(uuid) from public, anon, authenticated;


-- ═══ §3. Proof (executed on apply) ═════════════════════════════════════════

do $$
begin
  if has_function_privilege('anon', 'public.order_handoff_change_lines(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.order_handoff_change_lines(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.order_pi_versions_record_operations_handoff()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.order_pi_versions_record_operations_handoff()', 'EXECUTE') then
    raise exception 'pi change chain proof: a function is callable by a role that must not call it';
  end if;
  -- The function runs, and a handoff that does not exist still answers "not available".
  if public.order_handoff_change_lines('00000000-0000-0000-0000-000000000000')
       <> jsonb_build_object('available', false, 'lines', '[]'::jsonb) then
    raise exception 'pi change chain proof: an unknown handoff must answer available = false';
  end if;
end;
$$;
