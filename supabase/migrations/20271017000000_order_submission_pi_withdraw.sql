-- ════════════════════════════════════════════════════════════════════════════
-- 20271017000000 — ORDER STATUS: ERP STAYS ALIGNED THROUGH A REVISED PI,
--                  AND A REVISED PI CAN BE WITHDRAWN BEFORE OPERATIONS ACCEPTS IT
-- ════════════════════════════════════════════════════════════════════════════
--
-- THE BUSINESS RULE (owner, 14 Dec 2026, Order 551).
--   * ERP status is Aligned or Not Aligned. It turns Aligned when Operations
--     accepts the Order. Changing the PI of an aligned Order and sending the new
--     version to Operations does NOT change it: the Order is already on the ERP.
--   * Production status (orders.status) is changed by hand only. An advance
--     below 40% is a warning on the Order page, never a change of status.
--   * An administrator who sent a revised PI to Operations by mistake can
--     WITHDRAW it before Operations accepts it. The previous version is in force
--     again, exactly as it was; Operations' copy of the request and every
--     notification about it go; the Order's activity keeps the record. Either
--     the withdrawn version waits for a decision again (as before it was sent),
--     or it goes back to Sales with a comment.
--
-- WHAT THIS DOES, AND ONLY THIS:
--
--   §1  order_advance_hold_recheck() opens no hold, takes no alignment away and
--       tells nobody: it returns false. The page shows the below-40% warning
--       from the live advance position. Holds still open on an Order that is
--       ALIGNED could never close (a hold closes only when the Order is aligned
--       AGAIN) — Order 551's "Production on hold" — so they are closed here as
--       'retired'. Holds on an Order that a hold really un-aligned stay open:
--       Operations aligns it again as before, and that closes them.
--   §2  decide_order_operations_handoff(): a clarification flag on a version
--       Operations never accepted no longer takes the Order's alignment away.
--       Withdrawing an ACCEPTANCE still does. Otherwise unchanged.
--   §3  withdraw_order_pi_revision(version, send_to_sales, comment): the
--       withdrawal. Three guards learn ONE exception each, under the context
--       boe.pi_revision_withdraw = the withdrawn version's id, set only there:
--         order_pi_versions_guard           approved → pending / rejected, and
--                                           superseded → approved for the
--                                           version it had replaced;
--         order_operations_handoffs_guard   the withdrawn version's handoff may
--                                           be deleted, and the replaced
--                                           version's handoff un-superseded;
--         order_pi_revision_staged_parses_guard
--                                           the withdrawn version's stage may
--                                           be deleted (a re-approval writes a
--                                           new one).
--
-- DATA THIS CHANGES WHEN APPLIED: open order_advance_holds rows on Orders whose
-- production_alignment is 'aligned' get resolved_at = now(), resolution
-- 'retired' (the count is printed). Nothing else; no Order's status or
-- alignment moves.
--
-- ROLLBACK: re-run the previous definitions — order_advance_hold_recheck from
-- 20270227000000, decide_order_operations_handoff and order_pi_versions_guard
-- from 20270116000000, order_operations_handoffs_guard from 20261229000000,
-- order_pi_revision_staged_parses_guard from 20270113000000 — and
--   drop function public.withdraw_order_pi_revision(uuid, boolean, text);
-- Retired holds stay closed (they were dead records).

-- ═══ §1. An advance below 40% changes nothing ══════════════════════════════

create or replace function public.order_advance_hold_recheck(p_order_id uuid, p_cause text, p_detail jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- 20271017000000 (owner, 14 Dec 2026): an advance below 40% is a warning on
  -- the Order page, never a hold, a lost alignment or a status change.
  return false;
end;
$$;
comment on function public.order_advance_hold_recheck(uuid, text, jsonb) is
  'Internal. Since 20271017000000 it does nothing and returns false: an advance below 40% is shown as a warning on the Order page and changes no status. Kept so its callers (payment and value triggers, the revision approval) need no change.';
revoke execute on function public.order_advance_hold_recheck(uuid, text, jsonb) from public, anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.order_advance_holds'::regclass
                    and conname = 'order_advance_holds_resolution_check') then
    raise exception 'order_advance_holds_resolution_check not found; read the table before changing it';
  end if;
end $$;
alter table public.order_advance_holds drop constraint order_advance_holds_resolution_check;
alter table public.order_advance_holds add constraint order_advance_holds_resolution_check
  check (resolution in ('realigned', 'retired'));

do $$
declare
  v_count integer;
begin
  update public.order_advance_holds h
     set resolved_at = now(), resolved_by = null, resolution = 'retired'
    from public.orders o
   where o.id = h.order_id
     and h.resolved_at is null
     and o.production_alignment = 'aligned';
  get diagnostics v_count = row_count;
  raise notice '20271017000000: % open production hold(s) on aligned Orders retired', v_count;
end $$;

-- ═══ §2. A clarification flag keeps the alignment ═══════════════════════════
-- As 20270116000000 left it; the one change is marked 20271017000000.

create or replace function public.decide_order_operations_handoff(
  p_handoff_id uuid,
  p_decision   text,
  p_reason     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor    uuid := public.assert_order_submission_actor();
  v_order_id uuid;
  v_order    public.orders%rowtype;
  v_h        public.order_operations_handoffs%rowtype;
  v_version  public.order_pi_versions%rowtype;
  v_reason   text := nullif(btrim(coalesce(p_reason, '')), '');
  v_now      timestamptz := now();
  v_name     text;
  v_event    text;
  v_withdraw boolean := false;
  v_realign  boolean := false;
  v_current  uuid;
begin
  if p_decision is null or p_decision not in ('accepted', 'clarification_needed') then
    raise exception 'ORDER_OPERATIONS_HANDOFF_DECISION_UNKNOWN: the decision must be accepted or clarification_needed'
      using errcode = 'P0001';
  end if;
  if p_decision = 'clarification_needed' and v_reason is null then
    raise exception 'ORDER_OPERATIONS_HANDOFF_REASON_REQUIRED: say what needs clarifying before this version can be accepted'
      using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 1000 then
    raise exception 'ORDER_OPERATIONS_HANDOFF_REASON_TOO_LONG: the reason may be at most 1000 characters (this one is %)',
      char_length(v_reason) using errcode = 'P0001';
  end if;

  -- LOCK ORDER: the reviewer row (SHARE), then the Order, then the handoff —
  -- the order a revision approval takes. The reviewer row comes first because
  -- set_order_operations_reviewer() holds it FOR UPDATE while it locks this
  -- handoff and then needs FOR KEY SHARE on this Order (its history row's
  -- foreign key): holding the Order and then waiting on the handoff would
  -- close that cycle. SHARE does not serialize decisions with each other or
  -- with approvals; the Order lock does that.
  select order_id into v_order_id from public.order_operations_handoffs where id = p_handoff_id;
  if v_order_id is null then
    raise exception 'ORDER_OPERATIONS_HANDOFF_NOT_FOUND: that handoff no longer exists' using errcode = 'P0002';
  end if;
  perform 1 from public.order_operations_reviewers where duty = 'pi_handoff' for share;
  select * into v_order from public.orders where id = v_order_id for update;
  select * into v_h from public.order_operations_handoffs where id = p_handoff_id for update;
  if not found then
    raise exception 'ORDER_OPERATIONS_HANDOFF_NOT_FOUND: that handoff no longer exists' using errcode = 'P0002';
  end if;

  -- RE-ALIGNING a held Order (review R1): an ACCEPTED version whose Order lost
  -- its alignment to a production hold. The acceptance names whoever accepted
  -- it and stays that way; the person who may align it again is whoever is the
  -- operations reviewer NOW — a reassignment after the acceptance moves this
  -- duty, never the alignment itself.
  -- A superseded handoff is never re-aligned: it takes the ordinary path and
  -- is refused there as SUPERSEDED.
  v_realign := v_h.status = 'accepted' and p_decision = 'accepted' and v_h.superseded_at is null
               and v_order.production_alignment is distinct from 'aligned';

  -- ── Authority: the assigned reviewer (for a re-alignment, the CURRENT
  --    reviewer), active, able to open this Order, and nobody in their place ──
  if v_realign then
    select r.user_id into v_current from public.order_operations_reviewers r where r.duty = 'pi_handoff';
    if v_current is null then
      raise exception 'ORDER_REALIGN_NO_REVIEWER: no operations reviewer is assigned. An administrator can assign one in Control Center, or recover the alignment with a reason.'
        using errcode = 'P0001';
    end if;
    if v_current <> v_actor then
      raise exception 'ORDER_REALIGN_NOT_CURRENT_REVIEWER: only the current operations reviewer can align production again'
        using errcode = '42501';
    end if;
    if not public.operations_reviewer_can_open_order(v_actor, v_h.order_id) then
      raise exception 'You do not have access to this Order' using errcode = '42501';
    end if;
    if not exists (select 1 from public.order_advance_holds h where h.order_id = v_h.order_id and h.resolved_at is null) then
      raise exception 'ORDER_REALIGN_NOT_HELD: Order % is not on a production hold', v_order.display_number
        using errcode = 'P0001';
    end if;
  else
    if v_h.assigned_to is null then
      raise exception 'ORDER_OPERATIONS_HANDOFF_UNASSIGNED: no operations reviewer is assigned; an administrator must assign one in Control Center'
        using errcode = 'P0001';
    end if;
    if v_h.assigned_to <> v_actor then
      raise exception 'Only the assigned operations reviewer can decide this handoff'
        using errcode = '42501';
    end if;
    if not public.can_view_order_as_actor(v_h.order_id) then
      raise exception 'You do not have access to this Order' using errcode = '42501';
    end if;
  end if;

  -- ── State: live, about the version in force, on an open Order ──
  if v_order.status = 'cancelled' then
    raise exception 'ORDER_OPERATIONS_HANDOFF_CLOSED: Order % is cancelled', v_order.display_number
      using errcode = 'P0001';
  end if;
  if v_h.superseded_at is not null then
    raise exception 'ORDER_OPERATIONS_HANDOFF_SUPERSEDED: PI V% has been replaced by a later approved version; review the current one',
      v_h.version_number using errcode = 'P0001';
  end if;
  select * into v_version from public.order_pi_versions where id = v_h.pi_version_id;
  if not found or v_version.status <> 'approved'
     or exists (select 1 from public.order_pi_versions v
                 where v.order_id = v_h.order_id and v.status = 'approved' and v.id <> v_h.pi_version_id) then
    raise exception 'ORDER_OPERATIONS_HANDOFF_STALE: PI V% is no longer the approved version of Order %',
      v_h.version_number, v_order.display_number using errcode = 'P0001';
  end if;
  -- 20270116000000: an accepted version whose Order lost its alignment to a
  -- production hold (order_advance_holds) may be accepted again — the gate
  -- decides whether it can be aligned now.
  if v_h.status = 'accepted' and p_decision = 'accepted' and v_order.production_alignment = 'aligned' then
    raise exception 'ORDER_OPERATIONS_HANDOFF_ALREADY_ACCEPTED: PI V% was already accepted for production', v_h.version_number
      using errcode = 'P0001';
  end if;
  if v_h.status = 'clarification_needed' and p_decision = 'clarification_needed' then
    raise exception 'ORDER_OPERATIONS_HANDOFF_ALREADY_FLAGGED: PI V% is already flagged for clarification', v_h.version_number
      using errcode = 'P0001';
  end if;

  -- ── The decision ──
  if p_decision = 'accepted' and v_h.status = 'accepted' then
    -- RE-ALIGNING AFTER A HOLD (20270116000000). The acceptance on the row is
    -- what happened and stays exactly as it was; the Order is aligned against
    -- it again, as a new event naming who aligned it and when, next to the
    -- acceptance it stands on. The gate refuses it while the Order is short.
    v_event := 'operations_handoff_realigned';
    insert into public.order_activity_log (order_id, actor_id, event_type, payload)
    values (v_h.order_id, v_actor, v_event,
            jsonb_build_object('handoff_id', v_h.id, 'version_id', v_h.pi_version_id,
                               'version_number', v_h.version_number, 'note', v_reason,
                               'realigned_by', v_actor, 'realigned_at', v_now,
                               'accepted_by', v_h.accepted_by, 'accepted_at', v_h.accepted_at,
                               'hold_id', (select h.id from public.order_advance_holds h
                                            where h.order_id = v_h.order_id and h.resolved_at is null)));
    perform public.order_operations_handoff_set_alignment(
      v_h.order_id, v_actor, true, v_reason,
      jsonb_build_object('reason', 'operations_handoff_realigned', 'handoff_id', v_h.id,
                         'version_id', v_h.pi_version_id, 'version_number', v_h.version_number));
  elsif p_decision = 'accepted' then
    -- From awaiting, or from clarification_needed once the question is
    -- settled (including after a withdrawal: the new acceptance replaces the
    -- withdrawn one, and both are on the history as events).
    update public.order_operations_handoffs
       set status = 'accepted',
           accepted_by = v_actor, accepted_at = v_now, accepted_note = v_reason,
           acceptance_withdrawn_by = null, acceptance_withdrawn_at = null, acceptance_withdrawn_reason = null
     where id = v_h.id;
    v_event := 'operations_handoff_accepted';
    insert into public.order_activity_log (order_id, actor_id, event_type, payload)
    values (v_h.order_id, v_actor, v_event,
            jsonb_build_object('handoff_id', v_h.id, 'version_id', v_h.pi_version_id,
                               'version_number', v_h.version_number, 'note', v_reason,
                               'after_clarification', v_h.status = 'clarification_needed',
                               'after_withdrawal', v_h.acceptance_withdrawn_at is not null));
    -- ACCEPTING ALIGNS. The Order is in production against THIS version, by
    -- this reviewer, from now.
    perform public.order_operations_handoff_set_alignment(
      v_h.order_id, v_actor, true, v_reason,
      jsonb_build_object('reason', 'operations_handoff_accepted', 'handoff_id', v_h.id,
                         'version_id', v_h.pi_version_id, 'version_number', v_h.version_number));
  else
    v_withdraw := v_h.status = 'accepted';
    if v_withdraw then
      -- WITHDRAWING an acceptance: the acceptance stays on the row as what
      -- happened; the withdrawal says who took it back and why.
      update public.order_operations_handoffs
         set status = 'clarification_needed',
             acceptance_withdrawn_by = v_actor, acceptance_withdrawn_at = v_now, acceptance_withdrawn_reason = v_reason,
             clarification_by = v_actor, clarification_at = v_now, clarification_reason = v_reason
       where id = v_h.id;
      v_event := 'operations_handoff_acceptance_withdrawn';
    else
      update public.order_operations_handoffs
         set status = 'clarification_needed', clarification_by = v_actor,
             clarification_at = v_now, clarification_reason = v_reason
       where id = v_h.id;
      v_event := 'operations_handoff_clarification_needed';
    end if;
    insert into public.order_activity_log (order_id, actor_id, event_type, payload)
    values (v_h.order_id, v_actor, v_event,
            jsonb_build_object('handoff_id', v_h.id, 'version_id', v_h.pi_version_id,
                               'version_number', v_h.version_number, 'reason', v_reason,
                               'previously_accepted_at', case when v_withdraw then v_h.accepted_at end));
    -- 20271017000000 (owner, 14 Dec 2026): only WITHDRAWING AN ACCEPTANCE takes
    -- the alignment away. A question about a version Operations never accepted
    -- (a revised PI of an Order already on the ERP) leaves the ERP status as it is.
    if v_withdraw then
      perform public.order_operations_handoff_set_alignment(
        v_h.order_id, v_actor, false, v_reason,
        jsonb_build_object('reason', v_event, 'handoff_id', v_h.id,
                           'version_id', v_h.pi_version_id, 'version_number', v_h.version_number));
    end if;
  end if;

  -- The approver hears the outcome, unless they decided it themselves.
  if v_h.approved_by is not null and v_h.approved_by is distinct from v_actor then
    select nullif(btrim(u.full_name), '') into v_name from public.users u where u.id = v_actor;
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (
      v_h.approved_by, null, v_h.order_id, 'order_operations_review_decided'::notification_type,
      case
        when v_event = 'operations_handoff_realigned' then
          format('Order %s: %s aligned production again against PI V%s.', v_order.display_number, coalesce(v_name, 'The operations reviewer'), v_h.version_number)
        when p_decision = 'accepted' then
          format('Order %s: %s accepted PI V%s for production.', v_order.display_number, coalesce(v_name, 'The operations reviewer'), v_h.version_number)
        when v_withdraw then
          format('Order %s: %s withdrew the acceptance of PI V%s. Clarification needed.', v_order.display_number, coalesce(v_name, 'The operations reviewer'), v_h.version_number)
        else
          format('Order %s: %s cannot accept PI V%s. Clarification needed.', v_order.display_number, coalesce(v_name, 'The operations reviewer'), v_h.version_number)
      end,
      v_reason,
      true
    );
  end if;

  return jsonb_build_object(
    'handoff_id', v_h.id, 'order_id', v_h.order_id, 'version_id', v_h.pi_version_id,
    'version_number', v_h.version_number, 'status', p_decision,
    'production_alignment', case when p_decision = 'accepted' then 'aligned' else 'not_aligned' end,
    'withdrawn', v_withdraw);
end;
$$;

comment on function public.decide_order_operations_handoff(uuid, text, text) is
  'The assigned operations reviewer accepts a PI version for production — which ALIGNS the Order — or flags it as needing clarification (reason required, at most 1000 characters); on an accepted version, a flag is a withdrawal that keeps the acceptance on record and takes the alignment back. 20271017000000: a flag on a version never accepted leaves the alignment as it is. Re-checks under row locks: caller is the assigned, active reviewer who can open the Order; the handoff is live and about the Order''s current approved version; the Order is not cancelled. Writes the decision, the Order history events, and one notification to the approver. Acceptance means operations has reviewed and can work from this version, not that manufacturing work is done. 20270116000000: an accepted version whose Order lost its alignment to a production hold can be accepted again (operations_handoff_realigned), the acceptance on record unchanged; the 40% gate decides.';

revoke execute on function public.decide_order_operations_handoff(uuid, text, text) from public, anon;
grant  execute on function public.decide_order_operations_handoff(uuid, text, text) to authenticated;

-- ═══ §3a. Three guards learn the withdrawal ════════════════════════════════
-- Each exactly as its last definition left it (named above); the additions
-- are marked 20271017000000.

create or replace function public.order_pi_versions_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if public.in_test_data_cleanup() then
      return old;
    end if;
    raise exception
      'ORDER_PI_VERSION_IMMUTABLE: PI version history cannot be deleted'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      return new;
    end if;
    if new.status = 'approved' and new.version_number = 1
       and public.in_pi_submission_approval(new.submission_id) then
      return new;
    end if;
    raise exception
      'ORDER_PI_VERSION_INVALID: a PI version is created pending, or as V1 by approving the PI'
      using errcode = '42501';
  end if;

  if new.order_id        is distinct from old.order_id
     or new.submission_id  is distinct from old.submission_id
     or new.version_number is distinct from old.version_number
     or new.workbook_path  is distinct from old.workbook_path
     or new.workbook_name  is distinct from old.workbook_name
     or new.uploaded_by    is distinct from old.uploaded_by
     or new.uploaded_at    is distinct from old.uploaded_at
     or new.revision_reason is distinct from old.revision_reason
     or new.created_at     is distinct from old.created_at then
    raise exception
      'ORDER_PI_VERSION_IMMUTABLE: the identity and document of PI version % cannot be changed', old.id
      using errcode = '42501';
  end if;

  if new.status is not distinct from old.status then
    if old.status = 'admin_approved'
       and current_setting('boe.pi_revision_reapprove', true) = old.id::text
       and new.decision_reason is not distinct from old.decision_reason
       and new.operations_decided_by is null and new.operations_decided_at is null
       and new.operations_reason is null and new.applied_at is null
       and new.operations_reviewer is not distinct from old.operations_reviewer then
      return new;
    end if;
    if old.status <> 'pending'
       and (new.decided_by is distinct from old.decided_by
            or new.decided_at is distinct from old.decided_at
            or new.decision_reason is distinct from old.decision_reason
            or new.operations_decided_by is distinct from old.operations_decided_by
            or new.operations_decided_at is distinct from old.operations_decided_at
            or new.operations_reason is distinct from old.operations_reason
            or new.applied_at is distinct from old.applied_at) then
      raise exception
        'ORDER_PI_VERSION_IMMUTABLE: the decision on PI version % cannot be rewritten', old.id
        using errcode = '42501';
    end if;
    if new.operations_reviewer is distinct from old.operations_reviewer and old.status <> 'admin_approved' then
      raise exception
        'ORDER_PI_VERSION_IMMUTABLE: only a revision awaiting operations can be readdressed'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if old.status = 'pending' and new.status = 'rejected' then
    return new;
  end if;
  -- (20270116000000) An admin's approval puts the revision in force, inside
  -- approve_order_pi_revision()'s apply context and nowhere else.
  if old.status = 'pending' and new.status = 'approved'
     and current_setting('boe.pi_revision_apply', true) = new.submission_id::text
     and new.decided_by is not null and new.decided_at is not null then
    return new;
  end if;
  if old.status = 'pending' and new.status = 'admin_approved' then
    return new;
  end if;
  if old.status = 'admin_approved' and new.status = 'rejected'
     and new.operations_decided_at is not null then
    return new;
  end if;
  if old.status = 'admin_approved' and new.status = 'approved'
     and current_setting('boe.pi_revision_apply', true) = new.submission_id::text
     and new.operations_decided_at is not null then
    return new;
  end if;
  if old.status = 'approved' and new.status = 'superseded' then
    return new;
  end if;
  -- (20271017000000) WITHDRAWING a revised PI, inside withdraw_order_pi_revision()
  -- and nowhere else: it goes back to pending or to rejected, and the version
  -- it had replaced is approved again.
  if old.status = 'approved' and new.status in ('pending', 'rejected')
     and current_setting('boe.pi_revision_withdraw', true) = old.id::text then
    return new;
  end if;
  if old.status = 'superseded' and new.status = 'approved'
     and current_setting('boe.pi_revision_withdraw', true) = old.superseded_by_version_id::text
     and new.superseded_at is null and new.superseded_by_version_id is null then
    return new;
  end if;

  raise exception
    'ORDER_PI_VERSION_TRANSITION_INVALID: PI version % cannot move from % to %',
    old.id, old.status, new.status
    using errcode = '42501';
end;
$$;

revoke execute on function public.order_pi_versions_guard()
  from public, anon, authenticated, service_role;

create or replace function public.order_operations_handoffs_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if public.in_test_data_cleanup() then
      return old;
    end if;
    -- (20271017000000) The handoff of a revised PI that is being withdrawn.
    if current_setting('boe.pi_revision_withdraw', true) = old.pi_version_id::text
       and old.status <> 'accepted' then
      return old;
    end if;
    raise exception
      'ORDER_OPERATIONS_HANDOFF_PERMANENT: a handoff record is never deleted; it is superseded by the next approved version'
      using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.order_id is distinct from old.order_id
       or new.pi_version_id is distinct from old.pi_version_id
       or new.submission_id is distinct from old.submission_id
       or new.version_number is distinct from old.version_number
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.production_alignment_at_approval is distinct from old.production_alignment_at_approval
       or new.prior_handoff_status is distinct from old.prior_handoff_status
       or new.created_at is distinct from old.created_at then
      raise exception
        'ORDER_OPERATIONS_HANDOFF_FROZEN: the version, the approver and the approval time of a handoff cannot be changed'
        using errcode = 'P0001';
    end if;
    -- An acceptance is never silently edited or reverted to "awaiting": it is
    -- either in force, or withdrawn with a reason (an event on the Order).
    if old.status = 'accepted' and new.status = 'awaiting' then
      raise exception
        'ORDER_OPERATIONS_HANDOFF_ACCEPTED_IS_PERMANENT: an acceptance is withdrawn with a reason, never erased'
        using errcode = 'P0001';
    end if;
    if old.status = 'accepted' and new.status = 'clarification_needed' and (
         new.acceptance_withdrawn_at is null
         or new.accepted_by is distinct from old.accepted_by
         or new.accepted_at is distinct from old.accepted_at
         or new.accepted_note is distinct from old.accepted_note) then
      raise exception
        'ORDER_OPERATIONS_HANDOFF_ACCEPTED_IS_PERMANENT: withdrawing keeps who accepted, when and with what note'
        using errcode = 'P0001';
    end if;
    if old.status = new.status and (
         new.accepted_by is distinct from old.accepted_by
         or new.accepted_at is distinct from old.accepted_at
         or new.accepted_note is distinct from old.accepted_note
         or new.acceptance_withdrawn_by is distinct from old.acceptance_withdrawn_by
         or new.acceptance_withdrawn_at is distinct from old.acceptance_withdrawn_at
         or new.acceptance_withdrawn_reason is distinct from old.acceptance_withdrawn_reason
         or new.clarification_by is distinct from old.clarification_by
         or new.clarification_at is distinct from old.clarification_at
         or new.clarification_reason is distinct from old.clarification_reason) then
      raise exception
        'ORDER_OPERATIONS_HANDOFF_DECISION_IS_AN_EVENT: a decision''s actor, time and words change only with the decision itself'
        using errcode = 'P0001';
    end if;
    -- (20271017000000) The handoff the withdrawn version had superseded is live again.
    if old.superseded_at is not null
       and current_setting('boe.pi_revision_withdraw', true) = old.superseded_by_version_id::text
       and new.superseded_at is null and new.superseded_by_version_id is null
       and new.status = old.status and new.assigned_to is not distinct from old.assigned_to then
      return new;
    end if;
    if old.superseded_at is not null and (
         new.superseded_at is distinct from old.superseded_at
         or new.superseded_by_version_id is distinct from old.superseded_by_version_id
         or new.status is distinct from old.status
         or new.assigned_to is distinct from old.assigned_to) then
      raise exception
        'ORDER_OPERATIONS_HANDOFF_SUPERSEDED: a superseded handoff is history and cannot change'
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.order_operations_handoffs_guard() from public, anon, authenticated;

create or replace function public.order_pi_revision_staged_parses_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if public.in_test_data_cleanup() then return old; end if;
    -- (20271017000000) The stage of a revised PI that is being withdrawn.
    if current_setting('boe.pi_revision_withdraw', true) = old.version_id::text then return old; end if;
    raise exception 'ORDER_PI_REVISION_STAGE_IMMUTABLE: a staged revision cannot be deleted' using errcode = '42501';
  end if;
  -- A RE-APPROVAL (§6b) re-attributes the stage to the active admin who
  -- re-approved it, and changes nothing else.
  if current_setting('boe.pi_revision_reapprove', true) = old.version_id::text
     and old.applied_at is null and new.applied_at is null and new.applied_by is null
     and new.superseded_snapshot is null
     and new.version_id = old.version_id and new.submission_id = old.submission_id
     and new.payload = old.payload then
    return new;
  end if;
  -- Only the one-time application may be recorded; the payload never changes.
  if new.version_id is distinct from old.version_id or new.submission_id is distinct from old.submission_id
     or new.payload is distinct from old.payload or new.staged_by is distinct from old.staged_by
     or new.staged_at is distinct from old.staged_at or old.applied_at is not null then
    raise exception 'ORDER_PI_REVISION_STAGE_IMMUTABLE: a staged revision is written once and applied once' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.order_pi_revision_staged_parses_guard() from public, anon, authenticated, service_role;

-- ═══ §3b. withdraw_order_pi_revision ════════════════════════════════════════
--
-- An administrator (orders.approve_order, the authority that approves a
-- revised PI) takes back a revised PI that is in force but that Operations has
-- not accepted. Under the Order's row lock, in one transaction, the inverse of
-- approve_order_pi_revision():
--   1. the PI's lines and pictures are put back from the copy of the replaced
--      version kept at the approval (order_pi_version_contents);
--   2. so are its figures, parties, dates and terms (order_pi_content_keys());
--   3. the Order's client, dates and value go back to the staged snapshot,
--      through apply_order_amendment() — one 'order_amended' record;
--   4. every line gets its BOE code back; the codes the approval issued are
--      withdrawn with it;
--   5. the withdrawn version is pending again (as before it was sent), or
--      rejected with the comment (sent back to Sales); the replaced version is
--      approved again;
--   6. the withdrawn version's handoff is deleted (its line flags and answers
--      cascade) and the replaced version's handoff is live again — so the
--      Order's alignment, which never moved, stands on the version Operations
--      accepted;
--   7. its stage is deleted, so a re-approval stages it afresh;
--   8. the notifications its approval and review sent are taken back, and
--      generated documents are superseded;
--   9. 'pi_revision_withdrawn' is written to the Order's activity.
-- Refused: a version that is not a revised PI in force, one Operations has
-- accepted, a cancelled or dispatched Order, a dispatch planned since the
-- approval, another revision waiting for a decision, a missing copy of the
-- replaced version, a PI being processed.

create or replace function public.withdraw_order_pi_revision(
  p_version_id    uuid,
  p_send_to_sales boolean default false,
  p_comment       text    default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor    uuid := public.assert_order_submission_actor();
  v_now      timestamptz := now();
  v_to_sales boolean := coalesce(p_send_to_sales, false);
  v_comment  text := nullif(btrim(coalesce(p_comment, '')), '');
  v_ver      public.order_pi_versions%rowtype;   -- the version withdrawn
  v_prev     public.order_pi_versions%rowtype;   -- the version it replaced
  v_order    public.orders%rowtype;
  v_sub      public.order_submissions%rowtype;
  v_h        public.order_operations_handoffs%rowtype;
  v_stage    public.order_pi_revision_staged_parses%rowtype;
  v_content  jsonb;
  v_snap     jsonb;
  r          public.order_submissions%rowtype;
  v_reason   text;
  v_amend    jsonb;
  v_client   text;
  v_total    numeric;
  v_product  numeric;
  v_confirm  date;
  v_due      date;
  v_codes    jsonb;
  v_docs     integer;
  v_gone     integer;
  v_name     text;
begin
  if not coalesce(public.user_holds_permission(v_actor, 'orders', 'approve_order'), false) then
    raise exception 'You do not have permission to withdraw a revised PI' using errcode = '42501';
  end if;
  if v_to_sales and v_comment is null then
    raise exception 'ORDER_PI_WITHDRAW_COMMENT_REQUIRED: say what Sales should change before it goes back to them'
      using errcode = 'P0001';
  end if;
  if v_comment is not null and char_length(v_comment) > 1000 then
    raise exception 'ORDER_PI_WITHDRAW_COMMENT_TOO_LONG: the comment may be at most 1000 characters (this one is %)',
      char_length(v_comment) using errcode = 'P0001';
  end if;

  select * into v_ver from public.order_pi_versions where id = p_version_id;
  if not found then
    raise exception 'ORDER_PI_VERSION_NOT_FOUND: that PI version does not exist' using errcode = 'P0002';
  end if;

  -- LOCK ORDER as approve_order_pi_revision(): the reviewer row (SHARE), the
  -- Order, the PI, then the versions and the handoff.
  perform 1 from public.order_operations_reviewers where duty = 'pi_handoff' for share;
  select * into v_order from public.orders where id = v_ver.order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: That Order no longer exists' using errcode = 'P0002';
  end if;
  if v_order.status in ('cancelled', 'dispatched') then
    raise exception 'ORDER_PI_WITHDRAW_ORDER_CLOSED: Order % is %, so its PI can no longer be withdrawn',
      v_order.display_number, v_order.status using errcode = 'P0001';
  end if;
  select * into v_sub from public.order_submissions where id = v_ver.submission_id for update;
  if not found or v_sub.order_id is distinct from v_order.id then
    raise exception 'ORDER_PI_REVISION_INVALID: the PI behind Order % is not the one this version names',
      v_order.display_number using errcode = 'P0001';
  end if;
  if v_sub.processing_token is not null
     and v_sub.processing_started_at > now() - public.order_submission_processing_ttl() then
    raise exception 'ORDER_SUBMISSION_PROCESSING_BUSY: this PI is being processed right now; try again in a minute'
      using errcode = '55P03';
  end if;
  select * into v_ver from public.order_pi_versions where id = p_version_id for update;
  if v_ver.status <> 'approved' or v_ver.version_number < 2 then
    raise exception 'ORDER_PI_WITHDRAW_NOT_IN_FORCE: PI V% is not a revised PI in force (it is %), so there is nothing to withdraw',
      v_ver.version_number, v_ver.status using errcode = 'P0001';
  end if;
  select * into v_prev from public.order_pi_versions
   where order_id = v_order.id and status = 'superseded' and superseded_by_version_id = v_ver.id
   for update;
  if not found then
    raise exception 'ORDER_PI_WITHDRAW_NO_PREVIOUS: PI V% did not replace a version that can be put back',
      v_ver.version_number using errcode = 'P0001';
  end if;
  select * into v_h from public.order_operations_handoffs where pi_version_id = v_ver.id for update;
  if found and v_h.status = 'accepted' then
    raise exception 'ORDER_PI_WITHDRAW_ALREADY_ACCEPTED: Operations accepted PI V% on %, so it can no longer be withdrawn',
      v_ver.version_number, to_char(v_h.accepted_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.order_pi_versions v
              where v.order_id = v_order.id and v.status in ('pending', 'admin_approved')) then
    raise exception 'ORDER_PI_WITHDRAW_OTHER_OPEN: another revised PI of Order % is waiting for a decision; decide it before withdrawing PI V%',
      v_order.display_number, v_ver.version_number using errcode = 'P0001';
  end if;
  if exists (select 1 from public.order_dispatch_lots l
              where l.order_id = v_order.id and l.created_at >= coalesce(v_ver.applied_at, v_ver.decided_at)) then
    raise exception 'ORDER_PI_WITHDRAW_DISPATCH_PLANNED: a dispatch of Order % was planned against PI V%, so it can no longer be withdrawn',
      v_order.display_number, v_ver.version_number using errcode = 'P0001';
  end if;
  select * into v_stage from public.order_pi_revision_staged_parses where version_id = v_ver.id for update;
  select c.content into v_content from public.order_pi_version_contents c where c.version_id = v_prev.id;
  if v_stage.version_id is null or v_stage.superseded_snapshot is null or v_content is null
     or (v_stage.superseded_snapshot ->> 'version_id') is distinct from v_prev.id::text then
    raise exception 'ORDER_PI_WITHDRAW_NO_RECORD: the copy of PI V% kept when PI V% was approved is missing, so it cannot be put back automatically',
      v_prev.version_number, v_ver.version_number using errcode = 'P0001';
  end if;
  v_snap := v_stage.superseded_snapshot -> 'order';
  v_reason := left(format('PI V%s withdrawn before Operations accepted it; PI V%s is in force again.',
                          v_ver.version_number, v_prev.version_number) || coalesce(' ' || v_comment, ''), 500);

  perform set_config('boe.pi_revision_withdraw', v_ver.id::text, true);
  perform set_config('boe.pi_revision_apply', v_sub.id::text, true);
  perform set_config('boe.pi_revision_actor', v_actor::text, true);

  -- 1. Lines and pictures, the columns replace_order_submission_parse() writes.
  --    Deleting the lines unlinks their BOE codes (on delete set null).
  delete from public.order_submission_items where submission_id = v_sub.id;
  insert into public.order_submission_items (
    id, submission_id, source_row, item_sequence, source_product_code, product_name,
    quantity, dimensions, material, customization, cost_per_piece, total_amount,
    image_storage_path, image_mime_type, image_sha256, image_anchor_row, sort_order)
  select i.id, v_sub.id, i.source_row, i.item_sequence, i.source_product_code, i.product_name,
         i.quantity, i.dimensions, i.material, i.customization, i.cost_per_piece, i.total_amount,
         i.image_storage_path, i.image_mime_type, i.image_sha256, i.image_anchor_row, i.sort_order
    from jsonb_populate_recordset(null::public.order_submission_items,
                                  coalesce(v_content -> 'items', '[]'::jsonb)) i;
  insert into public.order_submission_item_images (
    submission_id, item_id, role, position, storage_path, mime_type, sha256, source_media_path, anchor_row, note)
  select v_sub.id, m.item_id, m.role, m.position, m.storage_path, m.mime_type, m.sha256,
         m.source_media_path, m.anchor_row, m.note
    from jsonb_populate_recordset(null::public.order_submission_item_images,
                                  coalesce(v_content -> 'images', '[]'::jsonb)) m;

  -- 2. Figures, parties, dates and terms: every key of order_pi_content_keys()
  --    (the self-check at the end of this file holds the list to it).
  r := jsonb_populate_record(v_sub, coalesce(v_content -> 'submission', '{}'::jsonb));
  update public.order_submissions set
    client_name = r.client_name, creation_date = r.creation_date, source_created_by = r.source_created_by,
    boe_gst = r.boe_gst, contact_number = r.contact_number,
    bill_to_name = r.bill_to_name, bill_to_phone = r.bill_to_phone, bill_to_gst = r.bill_to_gst,
    billing_address = r.billing_address, ship_to_name = r.ship_to_name, ship_to_phone = r.ship_to_phone,
    ship_to_gst = r.ship_to_gst, shipping_address = r.shipping_address,
    order_confirmation_date = r.order_confirmation_date, dispatch_commitment = r.dispatch_commitment,
    due_date = r.due_date,
    source_workbook_path = r.source_workbook_path, source_workbook_name = r.source_workbook_name,
    source_workbook_sha256 = r.source_workbook_sha256,
    gross_product_amount = r.gross_product_amount, discount_amount = r.discount_amount,
    subtotal_after_discount = r.subtotal_after_discount,
    fabric_cost = r.fabric_cost, fabric_cost_meaning = r.fabric_cost_meaning, fabric_cost_text = r.fabric_cost_text,
    packing_cost = r.packing_cost, packing_cost_meaning = r.packing_cost_meaning, packing_cost_text = r.packing_cost_text,
    transportation_amount = r.transportation_amount, transportation_text = r.transportation_text,
    total_before_gst = r.total_before_gst, gst_amount = r.gst_amount, grand_total = r.grand_total,
    billing_percentage = r.billing_percentage,
    fabric_responsibility = r.fabric_responsibility, commercial_terms_note = r.commercial_terms_note,
    client_city = r.client_city, payment_terms = r.payment_terms, billing_terms = r.billing_terms
  where id = v_sub.id;

  -- 3. The Order's client, dates and value as they were before the withdrawn
  --    version, as one amendment record (the approval wrote one too).
  --    shortcut: a figure the replaced version did not have (null) is not set back to null; apply_order_amendment() cannot clear a field.
  v_client  := case when (v_snap ->> 'client_name') is distinct from v_order.client_name
                    then v_snap ->> 'client_name' end;
  v_total   := case when (v_snap ->> 'total_value')::numeric is distinct from v_order.total_value
                    then (v_snap ->> 'total_value')::numeric end;
  v_product := case when (v_snap ->> 'total_product_value')::numeric is distinct from v_order.total_product_value
                    then (v_snap ->> 'total_product_value')::numeric end;
  v_confirm := case when (v_snap ->> 'confirm_date')::date is distinct from v_order.confirm_date
                    then (v_snap ->> 'confirm_date')::date end;
  v_due     := case when (v_snap ->> 'due_date')::date is distinct from v_order.due_date
                    then (v_snap ->> 'due_date')::date end;
  if v_client is not null or v_total is not null or v_product is not null
     or v_confirm is not null or v_due is not null then
    v_amend := public.apply_order_amendment(v_order.id, v_actor, v_reason, 'pi_revision', null,
                                            v_client, v_total, v_product, v_confirm, v_due, null, null);
  end if;
  if v_snap ? 'billing_percentage'
     and (v_snap ->> 'billing_percentage')::numeric is distinct from v_order.billing_percentage then
    perform set_config('boe.amendment_context', 'order_amendment', true);
    update public.orders set billing_percentage = (v_snap ->> 'billing_percentage')::numeric where id = v_order.id;
    perform set_config('boe.amendment_context', '', true);
  end if;

  -- 4. BOE codes: each line of the replaced version gets its code back. The
  --    codes the approval issued (created in its transaction, so at its
  --    applied_at) now name no line and are withdrawn with it, so a
  --    re-approval can issue them again instead of finding their item numbers
  --    retired.
  update public.order_product_codes c
     set submission_item_id = (m.key)::uuid
    from jsonb_each_text(coalesce(v_content -> 'codes', '{}'::jsonb)) m
   where c.order_id = v_order.id
     and c.boe_sequence = (m.value)::integer
     and c.submission_item_id is null
     and exists (select 1 from public.order_submission_items i
                  where i.id = (m.key)::uuid and i.submission_id = v_sub.id);
  with gone as (
    delete from public.order_product_codes c
     where c.order_id = v_order.id
       and c.submission_item_id is null
       and c.created_at = v_ver.applied_at
    returning 'BE' || lpad(c.boe_sequence::text, 3, '0') as code
  )
  select coalesce(jsonb_agg(code), '[]'::jsonb) into v_codes from gone;

  -- 5. The versions. The withdrawn one leaves 'approved' first (one current
  --    version per Order).
  if v_to_sales then
    update public.order_pi_versions
       set status = 'rejected', decided_by = v_actor, decided_at = v_now,
           decision_reason = v_comment, applied_at = null
     where id = v_ver.id;
  else
    update public.order_pi_versions
       set status = 'pending', decided_by = null, decided_at = null,
           decision_reason = null, applied_at = null
     where id = v_ver.id;
  end if;
  update public.order_pi_versions
     set status = 'approved', superseded_at = null, superseded_by_version_id = null
   where id = v_prev.id;

  -- 6. Operations' side.
  delete from public.order_operations_handoffs where pi_version_id = v_ver.id;
  update public.order_operations_handoffs
     set superseded_at = null, superseded_by_version_id = null,
         chain_holder = coalesce(chain_holder, case status when 'awaiting' then 'operations'
                                                           when 'clarification_needed' then 'coordinator' end)
   where pi_version_id = v_prev.id and superseded_by_version_id = v_ver.id;

  -- 7. The stage.
  delete from public.order_pi_revision_staged_parses where version_id = v_ver.id;

  -- 8. Notifications its approval and review sent; generated documents.
  delete from public.notifications n
   where n.entity_id = v_order.id
     and n.type in ('order_operations_review_requested', 'order_operations_review_decided')
     and n.created_at >= coalesce(v_ver.decided_at, v_ver.applied_at);
  get diagnostics v_gone = row_count;
  v_docs := public.supersede_order_documents(v_order.id, 'pi_data_amended');

  perform set_config('boe.pi_revision_apply', '', true);
  perform set_config('boe.pi_revision_actor', '', true);
  perform set_config('boe.pi_revision_withdraw', '', true);
  -- A line of the replaced version that had no code gets one, as at any approval.
  perform public.assign_order_product_codes(v_order.id, v_actor);

  -- 9. The record.
  insert into public.order_activity_log (order_id, actor_id, event_type, payload)
  values (v_order.id, v_actor, 'pi_revision_withdrawn',
          jsonb_build_object('version_id', v_ver.id, 'version_number', v_ver.version_number,
                             'restored_version_id', v_prev.id, 'restored_version_number', v_prev.version_number,
                             'sent_to_sales', v_to_sales, 'comment', v_comment,
                             'handoff_id', v_h.id, 'handoff_status', v_h.status,
                             'order_amendment', v_amend -> 'changes',
                             'codes_withdrawn', v_codes,
                             'notifications_removed', v_gone,
                             'superseded_documents', v_docs));

  if v_to_sales and v_ver.uploaded_by is not null and v_ver.uploaded_by <> v_actor then
    select nullif(btrim(u.full_name), '') into v_name from public.users u where u.id = v_actor;
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (v_ver.uploaded_by, null, v_order.id, 'order_operations_review_decided'::notification_type,
            format('Order %s: %s withdrew PI V%s and sent it back to you. PI V%s is in force.',
                   v_order.display_number, coalesce(v_name, 'an administrator'),
                   v_ver.version_number, v_prev.version_number),
            v_comment, true);
  end if;

  return jsonb_build_object(
    'version_id',              v_ver.id,
    'version_number',          v_ver.version_number,
    'status',                  case when v_to_sales then 'rejected' else 'pending' end,
    'restored_version_id',     v_prev.id,
    'restored_version_number', v_prev.version_number,
    'order_amendment',         v_amend -> 'changes',
    'codes_withdrawn',         v_codes);
end;
$$;
comment on function public.withdraw_order_pi_revision(uuid, boolean, text) is
  'An administrator (orders.approve_order) withdraws a revised PI that is in force but not accepted by Operations: the version it replaced is in force again exactly as it was (lines, pictures, figures, terms, the Order''s value and dates, BOE codes), its handoff is live again, the withdrawn version''s handoff, stage and notifications go, and it waits for a decision again or (send to Sales, comment required) is rejected. Writes pi_revision_withdrawn to the Order''s activity. 20271017000000.';
revoke execute on function public.withdraw_order_pi_revision(uuid, boolean, text) from public, anon;
grant  execute on function public.withdraw_order_pi_revision(uuid, boolean, text) to authenticated;

-- ═══ Self-checks ═════════════════════════════════════════════════════════════

do $$
declare
  v_src     text;
  v_missing text;
begin
  select string_agg(k, ', ') into v_missing
    from unnest(public.order_pi_content_keys()) k
   where not exists (select 1 from information_schema.columns c
                      where c.table_schema = 'public' and c.table_name = 'order_submissions' and c.column_name = k);
  if v_missing is not null then
    raise exception 'order_pi_content_keys() names columns order_submissions does not have: %', v_missing;
  end if;
  select p.prosrc into v_src from pg_proc p
   where p.oid = 'public.withdraw_order_pi_revision(uuid, boolean, text)'::regprocedure;
  select string_agg(k, ', ') into v_missing
    from unnest(public.order_pi_content_keys()) k
   where position((k || ' = r.' || k) in v_src) = 0;
  if v_missing is not null then
    raise exception 'withdraw_order_pi_revision() does not put back: %', v_missing;
  end if;
  if has_function_privilege('anon', 'public.withdraw_order_pi_revision(uuid, boolean, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.withdraw_order_pi_revision(uuid, boolean, text)', 'EXECUTE') then
    raise exception 'withdraw_order_pi_revision() must be callable by signed-in employees only';
  end if;
  if has_function_privilege('authenticated', 'public.order_advance_hold_recheck(uuid, text, jsonb)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.order_advance_hold_recheck(uuid, text, jsonb)', 'EXECUTE') then
    raise exception 'order_advance_hold_recheck() must stay internal';
  end if;
  if exists (select 1 from public.order_advance_holds h join public.orders o on o.id = h.order_id
              where h.resolved_at is null and o.production_alignment = 'aligned') then
    raise exception 'an open production hold remains on an aligned Order';
  end if;
end $$;
