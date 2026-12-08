-- Reviews — "On hold: waiting for Google", notices to the employee, and a daily reminder for reviewers.
--
-- WHY. A client posts a review but Google does not show it for a few days. Until now the only answer
-- was to reject it and have the employee reapply, again and again: three reviews went round three
-- times over 48 days in October and November 2026. The owner asked for a hold instead: keep the review
-- waiting until it goes live, and reject it by hand only if it never does.
--
-- THE SHAPE. A held review is still status 'pending_verification'. Being on hold is four columns:
--   hold_started_at, hold_started_by   who first put it on hold, and when
--   hold_next_check_at                 when a reviewer should look again (3 days after the last check)
--   hold_check_count                   how many times a reviewer found it not live yet (1 = the first hold)
-- So approve, reject, the monthly limit, duplicate checks, edit, delete, reports and month close all keep
-- working exactly as they do: to them a held review is a pending review. Nothing about money changes.
--
-- WHAT THIS ADDS
--   notification_type values  customer_review_approved / _rejected / _on_hold   (to the EMPLOYEE)
--                             customer_review_live_again / _reminder           (to REVIEWERS)
--   hold_customer_review_custom_submission(uuid)   a reviewer: "Not live yet" (first hold) or "Still not live" (a re-check)
--   release_customer_review_custom_hold(uuid)      the employee: "It is live now", back into the queue
--   customer_review_send_hold_reminders()          service role, daily cron: one digest per reviewer
--   customer_review_custom_submissions_guard()     re-created: the hold moves; a decision or an edit ends a hold
--   customer_review_custom_submissions_trail()     re-created: history rows for the hold, and the notices
--
-- NOTICES. Until now only reviewers were told anything. Now the employee is told when their review is
-- approved, rejected (including an approval taken back), put on hold or re-checked. Reviewers are told
-- when the employee says it is live now, and get one reminder a day (09:30 IST) when holds are due for a
-- re-check, a hold is 10 days old, or a review has waited more than 3 days. Phone alerts follow from
-- the existing notifications_push_dispatch trigger; nothing else is needed for them.
--
-- PRODUCTION SAFETY. Adds four nullable/defaulted columns (every existing row satisfies the new checks:
-- none is on hold), widens one CHECK, adds enum values, adds three functions, re-creates two trigger
-- functions with their old behaviour plus the additions, and re-creates the trail trigger with two more
-- columns. No row is updated. Re-runnable.
--
-- ROLLBACK
--   drop function if exists public.hold_customer_review_custom_submission(uuid);
--   drop function if exists public.release_customer_review_custom_hold(uuid);
--   drop function if exists public.customer_review_send_hold_reminders();
--   -- re-apply 20270304000000 §2 (guard) and §3 (trail), and 20270223000000 §5 (trail trigger);
--   -- then, once no row is on hold:
--   alter table public.customer_review_custom_submissions
--     drop constraint if exists custom_review_submission_hold_consistent,
--     drop column if exists hold_started_at, drop column if exists hold_started_by,
--     drop column if exists hold_next_check_at, drop column if exists hold_check_count;
--   -- Enum values cannot be dropped; unused values are harmless.

-- ═══ 1. Notification types ════════════════════════════════════════════════
--
-- Only named in function bodies, never used by a statement in this file, so Postgres never needs them
-- committed mid-transaction.

alter type notification_type add value if not exists 'customer_review_approved';
alter type notification_type add value if not exists 'customer_review_rejected';
alter type notification_type add value if not exists 'customer_review_on_hold';
alter type notification_type add value if not exists 'customer_review_live_again';
alter type notification_type add value if not exists 'customer_review_reminder';

-- ═══ 2. The hold columns ══════════════════════════════════════════════════

alter table public.customer_review_custom_submissions
  add column if not exists hold_started_at    timestamptz,
  add column if not exists hold_started_by    uuid references public.users(id),
  add column if not exists hold_next_check_at timestamptz,
  add column if not exists hold_check_count   integer not null default 0;

alter table public.customer_review_custom_submissions
  drop constraint if exists custom_review_submission_hold_consistent;
alter table public.customer_review_custom_submissions
  add constraint custom_review_submission_hold_consistent check (
    (hold_started_at is null and hold_started_by is null and hold_next_check_at is null and hold_check_count = 0)
    or (hold_started_at is not null and hold_started_by is not null and hold_next_check_at is not null
        and hold_check_count >= 1 and status = 'pending_verification'
        and hold_started_by <> submitted_by)
  );

create index if not exists customer_review_custom_submissions_hold_due_idx
  on public.customer_review_custom_submissions (hold_next_check_at)
  where hold_started_at is not null and deleted_at is null;

comment on column public.customer_review_custom_submissions.hold_started_at is
  'Set while the review is On hold (waiting for Google to show it). Still pending_verification; approve or reject end the hold.';
comment on column public.customer_review_custom_submissions.hold_next_check_at is
  'When a reviewer should check Google again: 3 days after the last check.';
comment on column public.customer_review_custom_submissions.hold_check_count is
  'How many times a reviewer found it not live yet while on hold (1 = the first hold). 0 when not on hold.';

-- ═══ 3. History: three more events ════════════════════════════════════════

alter table public.customer_review_custom_submission_events
  drop constraint if exists customer_review_custom_submission_events_event_type_check;
alter table public.customer_review_custom_submission_events
  add constraint customer_review_custom_submission_events_event_type_check
  check (event_type in ('submitted', 'rejected', 'reapplied', 'approved', 'edited', 'deleted',
                        'duplicate_flagged', 'duplicate_decided',
                        'held', 'hold_rechecked', 'hold_released'));

-- ═══ 4. The guard, re-created ═════════════════════════════════════════════
--
-- The 20270304000000 body, plus: (a) a pending review may move its hold columns and nothing else
-- (put on hold, re-checked, released); (b) an edit ends a hold (the employee changed the proof, so it
-- goes back to the queue); (c) any decision that moves a review out of pending ends its hold.

create or replace function public.customer_review_custom_submissions_guard()
returns trigger
language plpgsql
as $$
declare
  v_decision text[] := array[
    'status', 'approved_by', 'approved_at', 'credits_awarded', 'credit_transaction_id',
    'rejected_by', 'rejected_at', 'rejection_reason', 'updated_at',
    'reward_held', 'reward_reversal_transaction_id'
  ];
  v_reapply text[] := array[
    'status', 'approved_by', 'approved_at', 'credits_awarded', 'credit_transaction_id',
    'rejected_by', 'rejected_at', 'rejection_reason', 'updated_at',
    'review_type', 'published_on', 'remark',
    'proof_storage_path', 'proof_file_name', 'proof_mime_type', 'proof_byte_size', 'proof_content_sha256',
    'reviewer_name', 'review_text', 'reviewer_name_norm', 'review_text_norm', 'proof_phash',
    'candidate_note', 'reapplication_count', 'last_reapplied_at'
  ];
  v_edit text[] := array[
    'status', 'updated_at', 'reward_held',
    'review_type', 'published_on', 'remark',
    'proof_storage_path', 'proof_file_name', 'proof_mime_type', 'proof_byte_size', 'proof_content_sha256',
    'reviewer_name', 'review_text', 'reviewer_name_norm', 'review_text_norm', 'proof_phash',
    'edit_count', 'last_edited_at'
  ];
  v_delete text[] := array['deleted_at', 'deleted_by', 'reward_reversal_transaction_id', 'updated_at'];
  v_hold text[] := array['hold_started_at', 'hold_started_by', 'hold_next_check_at', 'hold_check_count', 'updated_at'];
begin
  if tg_op = 'DELETE' then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a custom review submission is never deleted — it is the audit record'
      using errcode = '42501';
  end if;

  if old.proof_phash is null and new.proof_phash is not null
     and (to_jsonb(new) - 'proof_phash' - 'updated_at') = (to_jsonb(old) - 'proof_phash' - 'updated_at') then
    return new;
  end if;

  if old.deleted_at is not null then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a deleted custom review submission is kept as it was'
      using errcode = '42501';
  end if;

  if new.deleted_at is not null then
    if (to_jsonb(new) - v_delete) <> (to_jsonb(old) - v_delete) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a delete may change nothing but the delete stamp'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if new.edit_count <> old.edit_count then
    if new.edit_count <> old.edit_count + 1 or new.last_edited_at is null then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: an edit is counted exactly once'
        using errcode = '42501';
    end if;
    if not (old.status in ('pending_verification', 'approved') and new.status = 'pending_verification') then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: only a pending or approved review can be edited'
        using errcode = '42501';
    end if;
    if (to_jsonb(new) - v_edit) <> (to_jsonb(old) - v_edit) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: an edit may change only the employee''s own content'
        using errcode = '42501';
    end if;
    if old.status = 'approved' and (new.review_type <> old.review_type or new.reward_held is not true) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: an approved review keeps its type and holds its credit while it is edited'
        using errcode = '42501';
    end if;
    -- An edit ends a hold: the employee changed the review, so it goes back to the queue.
    new.hold_started_at := null; new.hold_started_by := null; new.hold_next_check_at := null; new.hold_check_count := 0;
    new.updated_at := now();
    return new;
  end if;

  -- THE HOLD. A pending review may move its hold columns and nothing else: put on hold or re-checked
  -- (hold_check_count + 1, by hold_customer_review_custom_submission()) or released (all cleared, by
  -- release_customer_review_custom_hold()). Clients hold no table privilege; only those functions write.
  if old.status = 'pending_verification' and new.status = 'pending_verification'
     and (to_jsonb(new) - v_hold) is not distinct from (to_jsonb(old) - v_hold)
     and (to_jsonb(new) - 'updated_at') <> (to_jsonb(old) - 'updated_at') then
    if not (
      (new.hold_check_count = old.hold_check_count + 1 and new.hold_started_at is not null)
      or (old.hold_started_at is not null and new.hold_started_at is null and new.hold_check_count = 0)
    ) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a hold is placed, re-checked or released, one step at a time'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if old.status = 'rejected' and new.status = 'pending_verification' then
    if (to_jsonb(new) - v_reapply) <> (to_jsonb(old) - v_reapply) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a reapplication may change only the candidate''s corrections'
        using errcode = '42501';
    end if;
    if new.reapplication_count <> old.reapplication_count + 1
       or new.last_reapplied_at is null
       or new.last_reapplied_at is not distinct from old.last_reapplied_at then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a reapplication is counted exactly once'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if old.status = 'approved' and new.status = 'rejected' then
    if not exists (
      select 1 from public.customer_review_custom_duplicate_flags fl
       where fl.submission_id = old.id and fl.decision = 'duplicate' and fl.decided_at = now()
    ) and not (
      coalesce(current_setting('boe.custom_review_admin_reject', true), '') = old.id::text
      and public.customer_review_custom_is_admin(new.rejected_by)
    ) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a decided custom review submission is final'
        using errcode = '42501';
    end if;
    if (to_jsonb(new) - v_decision) <> (to_jsonb(old) - v_decision) then
      raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: only the decision on a custom review submission may change'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if old.status <> 'pending_verification' then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: a decided custom review submission is final'
      using errcode = '42501';
  end if;
  if (to_jsonb(new) - v_decision) <> (to_jsonb(old) - v_decision) then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_APPEND_ONLY: only the decision on a custom review submission may change'
      using errcode = '42501';
  end if;
  -- A decision ends a hold: approved or rejected, the review is no longer waiting for Google.
  if new.status <> 'pending_verification' then
    new.hold_started_at := null; new.hold_started_by := null; new.hold_next_check_at := null; new.hold_check_count := 0;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.customer_review_custom_submissions_guard() from public, anon, authenticated;

-- ═══ 5. The history and the notices, re-created ═══════════════════════════
--
-- The 20270304000000 body, plus: the employee is told about approval, rejection and the hold; the
-- hold's three events; reviewers are told when the employee says it is live now.

create or replace function public.customer_review_custom_submissions_trail()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_kind  text;
  v_name  text;
  v_type  text;
  v_title text;
  v_body  text;
  v_next  text;
begin
  v_type := case new.review_type when 'image' then 'Image' else 'Text' end;

  if tg_op = 'INSERT' then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, details, created_at)
    values (new.id, 'submitted', new.submitted_by,
            jsonb_build_object('review_type', new.review_type, 'published_on', new.published_on),
            new.submitted_at);
    v_kind := 'customer_review_submitted';

  elsif old.deleted_at is null and new.deleted_at is not null then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, details, created_at)
    values (new.id, 'deleted', new.deleted_by,
            jsonb_build_object(
              'by_owner', new.deleted_by = new.submitted_by,
              'status_at_delete', old.status,
              'credits_awarded', old.credits_awarded,
              'credits_reversed', new.reward_reversal_transaction_id is not null,
              'reversal_transaction_id', new.reward_reversal_transaction_id
            ),
            new.deleted_at);
    return null;

  elsif new.edit_count = old.edit_count + 1 then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, details, created_at)
    values (new.id, 'edited', new.submitted_by,
            jsonb_build_object(
              'edit', new.edit_count,
              'status_before', old.status,
              'sent_back_for_approval', old.status = 'approved',
              'credit_held', new.reward_held,
              'hold_ended', old.hold_started_at is not null,
              'previous', jsonb_build_object(
                'review_type', old.review_type, 'published_on', old.published_on, 'remark', old.remark,
                'reviewer_name', old.reviewer_name, 'review_text', old.review_text,
                'proof_storage_path', old.proof_storage_path, 'proof_file_name', old.proof_file_name
              ),
              'current', jsonb_build_object(
                'review_type', new.review_type, 'published_on', new.published_on, 'remark', new.remark,
                'reviewer_name', new.reviewer_name, 'review_text', new.review_text,
                'proof_storage_path', new.proof_storage_path, 'proof_file_name', new.proof_file_name
              ),
              'proof_replaced', old.proof_storage_path is distinct from new.proof_storage_path
            ),
            coalesce(new.last_edited_at, now()));
    if old.status <> 'approved' then
      return null;
    end if;
    v_kind := 'customer_review_reapplied';

  elsif old.status = 'pending_verification' and new.status = 'approved' then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, details, created_at)
    values (new.id, 'approved', new.approved_by,
            jsonb_build_object(
              'credits_awarded', new.credits_awarded,
              'credit_transaction_id', new.credit_transaction_id,
              'reaffirmed_after_edit', old.reward_held,
              'was_on_hold', old.hold_started_at is not null
            ),
            coalesce(new.approved_at, now()));
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (new.submitted_by, null, new.id, 'customer_review_approved'::notification_type,
            format('Your %s Review was approved.', v_type),
            case when old.reward_held
              then format('%s · approved again · your credit stands', new.submission_ref)
              else format('%s · +%s BOE Credits', new.submission_ref, rtrim(rtrim(new.credits_awarded::text, '0'), '.'))
            end,
            true);
    return null;

  elsif old.status in ('pending_verification', 'approved') and new.status = 'rejected' then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, reason, details, created_at)
    values (new.id, 'rejected', new.rejected_by, new.rejection_reason,
            jsonb_build_object(
              'previous_status', old.status,
              'new_status', 'rejected',
              'reversed_approval', old.status = 'approved',
              'previous_approved_by', old.approved_by,
              'previous_approved_at', old.approved_at,
              'previous_credits_awarded', old.credits_awarded,
              'credit_reversed', new.reward_reversal_transaction_id is not null,
              'reversal_transaction_id', new.reward_reversal_transaction_id,
              'was_on_hold', old.hold_started_at is not null
            ),
            coalesce(new.rejected_at, now()));
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (new.submitted_by, null, new.id, 'customer_review_rejected'::notification_type,
            case when old.status = 'approved'
              then format('The approval of your %s Review was taken back.', v_type)
              else format('Your %s Review was rejected.', v_type)
            end,
            left(format('%s · %s', new.submission_ref, new.rejection_reason), 300),
            true);
    return null;

  elsif old.status = 'pending_verification' and new.status = 'pending_verification'
        and new.hold_check_count = old.hold_check_count + 1 then
    v_next := trim(to_char(new.hold_next_check_at at time zone 'Asia/Kolkata', 'FMDD Mon'));
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, details, created_at)
    values (new.id, case when old.hold_started_at is null then 'held' else 'hold_rechecked' end,
            coalesce(auth.uid(), new.hold_started_by),
            jsonb_build_object('check', new.hold_check_count, 'next_check_at', new.hold_next_check_at),
            now());
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (new.submitted_by, null, new.id, 'customer_review_on_hold'::notification_type,
            case when old.hold_started_at is null
              then format('Your %s Review is on hold: Google is not showing it yet.', v_type)
              else format('Your %s Review is still not visible on Google.', v_type)
            end,
            format('%s · next check %s · ask the client not to delete and repost it', new.submission_ref, v_next),
            true);
    return null;

  elsif old.status = 'pending_verification' and new.status = 'pending_verification'
        and old.hold_started_at is not null and new.hold_started_at is null then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, details, created_at)
    values (new.id, 'hold_released', coalesce(auth.uid(), new.submitted_by),
            jsonb_build_object('checks_while_on_hold', old.hold_check_count, 'on_hold_since', old.hold_started_at),
            now());
    v_kind := 'customer_review_live_again';

  elsif old.status = 'rejected' and new.status = 'pending_verification' then
    insert into public.customer_review_custom_submission_events (submission_id, event_type, actor_id, note, details, created_at)
    values (new.id, 'reapplied', new.submitted_by, new.candidate_note,
            jsonb_build_object(
              'attempt', new.reapplication_count,
              'previous', jsonb_build_object(
                'review_type', old.review_type, 'published_on', old.published_on, 'remark', old.remark,
                'reviewer_name', old.reviewer_name, 'review_text', old.review_text,
                'proof_storage_path', old.proof_storage_path, 'proof_file_name', old.proof_file_name,
                'rejection_reason', old.rejection_reason, 'rejected_by', old.rejected_by, 'rejected_at', old.rejected_at
              ),
              'current', jsonb_build_object(
                'review_type', new.review_type, 'published_on', new.published_on, 'remark', new.remark,
                'reviewer_name', new.reviewer_name, 'review_text', new.review_text,
                'proof_storage_path', new.proof_storage_path, 'proof_file_name', new.proof_file_name
              ),
              'proof_replaced', old.proof_storage_path is distinct from new.proof_storage_path
            ),
            coalesce(new.last_reapplied_at, now()));
    v_kind := 'customer_review_reapplied';

  else
    return null;
  end if;

  select full_name into v_name from public.users where id = new.submitted_by;
  if v_kind = 'customer_review_submitted' then
    v_title := format('%s submitted a custom %s Review for approval.', coalesce(nullif(btrim(v_name), ''), 'An employee'), v_type);
    v_body  := new.submission_ref;
  elsif v_kind = 'customer_review_live_again' then
    v_title := format('%s says a custom %s Review on hold is now live on Google.', coalesce(nullif(btrim(v_name), ''), 'An employee'), v_type);
    v_body  := format('%s · check it again', new.submission_ref);
  elsif tg_op = 'UPDATE' and new.edit_count = old.edit_count + 1 then
    v_title := format('%s edited an approved custom %s Review; it needs approval again.', coalesce(nullif(btrim(v_name), ''), 'An employee'), v_type);
    v_body  := format('%s · edit %s · credit stays in balance', new.submission_ref, new.edit_count);
  else
    v_title := format('%s reapplied a rejected custom %s Review for approval.', coalesce(nullif(btrim(v_name), ''), 'An employee'), v_type);
    v_body  := format('%s · reapplication %s', new.submission_ref, new.reapplication_count);
  end if;

  insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
  select r.user_id, null, new.id, v_kind::notification_type, v_title, v_body, true
    from public.customer_review_custom_reviewer_ids(new.submitted_by) r;

  return null;
end;
$$;

revoke execute on function public.customer_review_custom_submissions_trail() from public, anon, authenticated;

-- The trail now also fires when the hold moves.
drop trigger if exists customer_review_custom_submissions_trail on public.customer_review_custom_submissions;
create trigger customer_review_custom_submissions_trail
  after insert or update of status, deleted_at, edit_count, hold_started_at, hold_check_count
  on public.customer_review_custom_submissions
  for each row execute function public.customer_review_custom_submissions_trail();

-- ═══ 6. A reviewer: "Not live yet" / "Still not live" ═════════════════════

create or replace function public.hold_customer_review_custom_submission(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s     public.customer_review_custom_submissions%rowtype;
  v_uid uuid := auth.uid();
  v_re  boolean;
begin
  if v_uid is null then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_UNAUTHORIZED: Sign in to continue' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.users u where u.id = v_uid and u.is_active and coalesce(u.is_deleted, false) = false
  ) then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_UNAUTHORIZED: Your account is not active' using errcode = '42501';
  end if;
  if not public.resolve_permission(v_uid, 'customer_review_requests', 'verify') then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_UNAUTHORIZED: Putting a review on hold needs the Verify permission'
      using errcode = '42501';
  end if;

  select * into s from public.customer_review_custom_submissions where id = p_submission_id for update;
  if not found or s.deleted_at is not null then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_NOT_FOUND: That submission no longer exists' using errcode = 'P0002';
  end if;
  if s.submitted_by = v_uid then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_SELF: You cannot decide your own submission' using errcode = '42501';
  end if;
  if s.status <> 'pending_verification' then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_DECIDED: Only a review waiting for approval can be put on hold' using errcode = '55000';
  end if;

  -- A double click or a retry within 10 minutes of the last check counts once.
  if s.hold_started_at is not null and s.hold_next_check_at > now() + interval '3 days' - interval '10 minutes' then
    return jsonb_build_object('submission', to_jsonb(s), 'already_checked', true, 'rechecked', s.hold_check_count > 1);
  end if;

  v_re := s.hold_started_at is not null;
  update public.customer_review_custom_submissions
     set hold_started_at    = coalesce(hold_started_at, now()),
         hold_started_by    = coalesce(hold_started_by, v_uid),
         hold_next_check_at = now() + interval '3 days',
         hold_check_count   = hold_check_count + 1
   where id = s.id
   returning * into s;

  return jsonb_build_object('submission', to_jsonb(s), 'already_checked', false, 'rechecked', v_re);
end;
$$;

revoke execute on function public.hold_customer_review_custom_submission(uuid) from public, anon;
grant  execute on function public.hold_customer_review_custom_submission(uuid) to authenticated;

-- ═══ 7. The employee: "It is live now" ════════════════════════════════════

create or replace function public.release_customer_review_custom_hold(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s     public.customer_review_custom_submissions%rowtype;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_UNAUTHORIZED: Sign in to continue' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.users u where u.id = v_uid and u.is_active and coalesce(u.is_deleted, false) = false
  ) then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_UNAUTHORIZED: Your account is not active' using errcode = '42501';
  end if;

  select * into s from public.customer_review_custom_submissions where id = p_submission_id for update;
  if not found or s.deleted_at is not null then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_NOT_FOUND: That submission no longer exists' using errcode = 'P0002';
  end if;
  if s.submitted_by <> v_uid then
    raise exception 'CUSTOMER_REVIEW_CUSTOM_NOT_OWNER: Only the person who submitted this review can say it is live'
      using errcode = '42501';
  end if;
  if s.status <> 'pending_verification' or s.hold_started_at is null then
    return jsonb_build_object('submission', to_jsonb(s), 'already_released', true);
  end if;

  update public.customer_review_custom_submissions
     set hold_started_at = null, hold_started_by = null, hold_next_check_at = null, hold_check_count = 0
   where id = s.id
   returning * into s;

  return jsonb_build_object('submission', to_jsonb(s), 'already_released', false);
end;
$$;

revoke execute on function public.release_customer_review_custom_hold(uuid) from public, anon;
grant  execute on function public.release_customer_review_custom_hold(uuid) to authenticated;

-- ═══ 8. The daily reminder to reviewers ═══════════════════════════════════
--
-- SERVICE ROLE ONLY, called by the Vercel cron /api/customer-reviews/reminders. One notification per
-- reviewer per Asia/Kolkata day, only when there is something to do, never about their own reviews.

create or replace function public.customer_review_send_hold_reminders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_r       record;
  v_count   integer := 0;
  v_today   date := (now() at time zone 'Asia/Kolkata')::date;
  v_due     integer;
  v_stale   integer;
  v_waiting integer;
  v_parts   text[];
begin
  for v_r in select r.user_id from public.customer_review_custom_reviewer_ids(null) r loop
    if exists (
      select 1 from public.notifications n
       where n.user_id = v_r.user_id
         and n.type = 'customer_review_reminder'::notification_type
         and (n.created_at at time zone 'Asia/Kolkata')::date = v_today
    ) then
      continue;
    end if;

    select count(*) filter (where s.hold_started_at is not null and s.hold_next_check_at <= now()),
           count(*) filter (where s.hold_started_at is not null and s.hold_started_at <= now() - interval '10 days'),
           count(*) filter (where s.hold_started_at is null
                              and greatest(s.submitted_at, coalesce(s.last_reapplied_at, s.submitted_at),
                                           coalesce(s.last_edited_at, s.submitted_at)) <= now() - interval '3 days')
      into v_due, v_stale, v_waiting
      from public.customer_review_custom_submissions s
     where s.status = 'pending_verification'
       and s.deleted_at is null
       and s.submitted_by <> v_r.user_id;

    if v_due = 0 and v_stale = 0 and v_waiting = 0 then
      continue;
    end if;

    v_parts := array[]::text[];
    if v_due > 0 then
      v_parts := v_parts || format('%s on hold to check on Google again', v_due);
    end if;
    if v_waiting > 0 then
      v_parts := v_parts || format('%s waiting more than 3 days', v_waiting);
    end if;

    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    values (v_r.user_id, null, null, 'customer_review_reminder'::notification_type,
            case when array_length(v_parts, 1) is null
              then 'Custom reviews on hold for 10 days or more.'
              else 'Custom reviews need you: ' || array_to_string(v_parts, ', ') || '.'
            end,
            case when v_stale > 0
              then format('%s on hold for 10 days or more: reject if still not live.', v_stale)
              else 'Open Custom Submissions.'
            end,
            true);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.customer_review_send_hold_reminders() from public, anon, authenticated;
grant  execute on function public.customer_review_send_hold_reminders() to service_role;

-- ═══ 9. Assertions ════════════════════════════════════════════════════════

do $$
begin
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'customer_review_custom_submissions'
         and column_name in ('hold_started_at', 'hold_started_by', 'hold_next_check_at', 'hold_check_count')) <> 4 then
    raise exception 'CUSTOMER_REVIEW_HOLD: a hold column is missing';
  end if;
  if exists (select 1 from public.customer_review_custom_submissions
              where hold_started_at is not null or hold_check_count <> 0) then
    raise exception 'CUSTOMER_REVIEW_HOLD: no review may be on hold when this file is applied';
  end if;
  if not has_function_privilege('authenticated', 'public.hold_customer_review_custom_submission(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.release_customer_review_custom_hold(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.hold_customer_review_custom_submission(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.release_customer_review_custom_hold(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.customer_review_send_hold_reminders()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.customer_review_send_hold_reminders()', 'EXECUTE') then
    raise exception 'CUSTOMER_REVIEW_HOLD: function privileges are wrong';
  end if;
  if has_table_privilege('authenticated', 'public.customer_review_custom_submissions', 'UPDATE') then
    raise exception 'CUSTOMER_REVIEW_HOLD: clients must not write the submissions table';
  end if;
  if (select count(*) from pg_enum e join pg_type t on t.oid = e.enumtypid
       where t.typname = 'notification_type'
         and e.enumlabel in ('customer_review_approved', 'customer_review_rejected', 'customer_review_on_hold',
                             'customer_review_live_again', 'customer_review_reminder')) <> 5 then
    raise exception 'CUSTOMER_REVIEW_HOLD: a notification type is missing';
  end if;
end;
$$;
