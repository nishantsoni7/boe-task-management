-- 20271032000000_pi_draft_without_payment.sql
--
-- THE OWNER SENDS A DRAFT PI ON WITHOUT PAYMENT (owner, 2026-12-16).
--
-- "I should be able to convert it into order and send it to Operations
-- without adding payment (but only me with exceptions)."
--
-- 20271030000000 let a holder of orders.approve_advance_exception submit a
-- RETURNED PI below the advance with a reason, the exception approved in the
-- same call ("Take back"). A DRAFT PI still needed its salesperson to ask
-- (ORDER_SUBMISSION_ADVANCE_NOT_OWNER), and a draft the owner made himself
-- went 'pending' for him to approve in a second step. This migration re-emits
-- submit_pi_for_review_internal (previous definition
-- 20271030000000_pi_take_back_from_sales.sql) with ONE change of rule: on a
-- DRAFT PI the owner account (is_orders_owner()), whoever made the PI, submits
-- below the advance with the exception approved in the same call. Nobody
-- else: the returned-PI rule and the salesperson's pending request are
-- unchanged. Every other check (completeness,
-- workbook, images, the reason being one of the three) is the applied text.
-- The PI's approved exception is what lets Approve PI & Create Order make the
-- Order and lets Operations align it (order_advance_position reads it).
--
-- Replaces a function only: no table, column or row changes.

set local lock_timeout = '5s';

drop table if exists pg_temp.take_back_acl_before;
create temp table take_back_acl_before as
select p.proacl::text as acl, p.prosecdef as secdef, p.proconfig::text as config
  from pg_proc p
 where p.oid = 'public.submit_pi_for_review_internal(uuid, text, text, text, text)'::regprocedure;

-- submit_pi_for_review_internal: previous definition 20271030000000_pi_take_back_from_sales.sql
create or replace function public.submit_pi_for_review_internal(
  p_submission_id uuid,
  p_note          text,
  p_reason        text,
  p_payment_terms text,
  p_billing_terms text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor      uuid := public.assert_order_submission_actor();
  v_sub        public.order_submissions%rowtype;
  v_item_count integer;
  v_incomplete integer;
  v_bad        integer;
  v_bad_row    integer;
  v_note       text := nullif(btrim(coalesce(p_note, '')), '');
  v_reason     text := nullif(btrim(coalesce(p_reason, '')), '');
  v_pay_terms  text := nullif(btrim(coalesce(p_payment_terms, '')), '');
  v_bill_terms text := nullif(btrim(coalesce(p_billing_terms, '')), '');
  v_verified   numeric;
  v_unverified numeric;
  v_attached   numeric;
  v_required   numeric;
  v_percent    numeric;
  v_attached_percent numeric;
  v_standard   numeric := public.order_submission_standard_advance_percent();
  v_route      text;
  v_reason_code text;
  v_keep       boolean := false;
  v_requested  boolean := false;
  v_meta       jsonb;
  -- ── Added by 20261224000000, for the auto-approval block at the foot ──
  v_can_approve   boolean := false;
  v_submitted_at  timestamptz;
  v_pi_now        timestamptz;
  v_auto_approved boolean := false;
  -- ── Added by 20271030000000: management takes a returned PI back ──
  v_taken_back    boolean := false;
begin
  if not public.actor_has_module_permission('orders', 'create') then
    raise exception 'You do not have permission to submit an order submission'
      using errcode = '42501';
  end if;

  if v_note is not null and char_length(v_note) > 1000 then
    raise exception
      'ORDER_SUBMISSION_NOTE_TOO_LONG: a reply may be at most 1000 characters (this one is %)',
      char_length(v_note)
      using errcode = 'P0001';
  end if;

  if v_reason is not null and char_length(v_reason) > 1000 then
    raise exception
      'ORDER_SUBMISSION_ADVANCE_REASON_TOO_LONG: a reason may be at most 1000 characters (this one is %)',
      char_length(v_reason)
      using errcode = 'P0001';
  end if;

  if v_pay_terms is not null and char_length(v_pay_terms) > 500 then
    raise exception
      'ORDER_SUBMISSION_TERMS_TOO_LONG: payment terms may be at most 500 characters (these are %)',
      char_length(v_pay_terms)
      using errcode = 'P0001';
  end if;

  if v_bill_terms is not null and char_length(v_bill_terms) > 500 then
    raise exception
      'ORDER_SUBMISSION_TERMS_TOO_LONG: billing terms may be at most 500 characters (these are %)',
      char_length(v_bill_terms)
      using errcode = 'P0001';
  end if;

  select * into v_sub
  from public.order_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'Order submission % not found', p_submission_id using errcode = 'P0002';
  end if;

  if not public.can_edit_order_submission(p_submission_id) then
    raise exception 'This order submission cannot be submitted by you in its current state'
      using errcode = '42501';
  end if;

  if v_sub.grand_total is null then
    raise exception
      'ORDER_SUBMISSION_ADVANCE_TOTAL_MISSING: this PI has no stored grand total, so its payment position cannot be judged'
      using errcode = 'P0001';
  end if;

  -- 20270227000000: the 40% is of the TOTAL BEFORE GST. A PI that states a grand
  -- total but no usable pre-GST figure is incomplete, in the same words.
  if v_sub.total_before_gst is null
     or v_sub.total_before_gst = 'NaN'::numeric
     or v_sub.total_before_gst <= 0
     or v_sub.total_before_gst > v_sub.grand_total then
    raise exception
      'ORDER_SUBMISSION_ADVANCE_TOTAL_MISSING: this PI has no stored total before GST, so its payment position cannot be judged'
      using errcode = 'P0001';
  end if;

  -- The live payment position, under the same locks the approval takes:
  -- payments before allocations, both in id order.
  perform 1
  from public.finance_payment_requests f
  where f.id in (
    select a.payment_request_id
    from public.finance_payment_allocations a
    where a.order_submission_id = p_submission_id
  )
  order by f.id
  for update;

  perform 1
  from public.finance_payment_allocations a
  where a.order_submission_id = p_submission_id
  order by a.id
  for update;

  v_verified   := public.order_submission_verified_payment(p_submission_id);
  v_unverified := public.order_submission_unverified_payment(p_submission_id);
  v_attached   := v_verified + v_unverified;
  v_required   := public.order_submission_required_payment(v_sub.total_before_gst);

  -- THE ROUTE IS CHOSEN ON ATTACHED PAYMENT. Money the client has paid and
  -- Finance has not yet looked at is not a reason to make the employee argue
  -- for an exception; it is a reason for Finance to look. Below 40% attached —
  -- zero included — the business must be told why before it is asked.
  v_route := case when v_attached >= v_required then 'standard' else 'exception' end;

  v_attached_percent := case
    when v_attached = 0 then 0
    else coalesce(public.order_submission_advance_percent_of(v_sub.total_before_gst, v_attached), 0)
  end;

  if v_route = 'exception' then
    if v_reason is null then
      raise exception
        'ORDER_SUBMISSION_EXCEPTION_REASON_REQUIRED: say why an Order should be confirmed below the standard %% requirement'
        using errcode = 'P0001';
    end if;

    -- ── 20270114000000: ONE OF THREE REASONS, and nothing else ──
    --
    -- The reason is one of the three the screen offers, stated in words the
    -- admin reads as they are: 'Against client PO', 'Sample order', or
    -- 'Other: <remark>' where the remark says something (at least 10
    -- characters). Anything else is refused rather than stored, so every
    -- request carries a category an admin can filter and reason about.
    --
    -- PAYMENT TERMS ARE NO LONGER DEMANDED HERE. They remain part of the
    -- exception's recorded basis below — order_submission_exception_current()
    -- still compares them — and are still stored when given. Choosing a reason
    -- decides nothing: the request is 'pending' until an admin holding
    -- orders.approve_advance_exception approves it, exactly as before.
    -- (Refused below, once v_keep is known: an exception this PI already
    -- holds is kept word for word, whatever words it was given in.)
    v_reason_code := public.order_submission_exception_reason_code(v_reason);

    -- TAKE BACK (20271030000000, owner 2026-12-16). A PI management returned to
    -- Sales can sit there unanswered. Somebody who holds
    -- orders.approve_advance_exception may submit it below the advance in their
    -- own words: they are the person who would decide the request anyway, so it
    -- is decided in the same breath (approved below) instead of being asked of
    -- themselves. Only on a RETURNED PI; anywhere else the owner rule stands.
    -- 20271032000000 (owner, 2026-12-16): a DRAFT the owner account sends on,
    -- whoever made it, is decided here too: he would only approve it next.
    if v_sub.status = 'draft' and public.is_orders_owner() then
      v_taken_back := true;
    elsif not (v_sub.created_by = v_actor or v_sub.submitted_by = v_actor) then
      if v_sub.status = 'needs_changes'
         and public.actor_has_module_permission('orders', 'approve_advance_exception') then
        v_taken_back := true;
      else
        raise exception
          'ORDER_SUBMISSION_ADVANCE_NOT_OWNER: only the owner of this PI may request an advance exception'
          using errcode = '42501';
      end if;
    end if;

    -- THE SNAPSHOT keeps its applied meaning: verified payment, truncated and
    -- never rounded. On this route verified <= attached < the requirement, so
    -- the "strictly below 40" row constraint holds by construction.
    v_percent := case
      when v_verified = 0 then 0
      else coalesce(
        public.order_submission_advance_percent_of(v_sub.total_before_gst, v_verified), 0)
    end;

    if v_percent >= v_standard then
      raise exception
        'ORDER_SUBMISSION_ADVANCE_TOTAL_NOT_POSITIVE: this PI has no positive total before GST to measure a payment percentage against'
        using errcode = 'P0001';
    end if;

    v_keep := coalesce(
      v_sub.advance_condition = 'exception'
      and v_sub.advance_exception_reason is not distinct from v_reason
      and public.order_submission_exception_current(
            v_sub.advance_exception_status,
            v_sub.advance_exception_decided_grand_total,     v_sub.grand_total,
            v_sub.advance_exception_decided_workbook_sha256, v_sub.source_workbook_sha256,
            v_sub.advance_exception_decided_payment_terms,   v_pay_terms,
            v_sub.advance_exception_decided_billing_terms,   v_bill_terms),
      false
    );

    -- A PI returned for changes whose exception still stands — the same
    -- reason, the figures it was decided on unchanged — resubmits with it
    -- untouched, even when that reason was written before the three existed.
    -- Only a NEW request must be one of the three.
    if v_reason_code is null and not v_keep then
      raise exception
        'ORDER_SUBMISSION_EXCEPTION_REASON_INVALID: choose Against client PO, Sample order, or Other with a remark of at least 10 characters'
        using errcode = 'P0001';
    end if;
  end if;

  -- ── The completeness checks, identical to every other submission path ──
  if jsonb_array_length(v_sub.parse_blocking_issues) > 0 then
    raise exception
      'ORDER_SUBMISSION_BLOCKED: % issue(s) must be fixed in the workbook before this can be submitted',
      jsonb_array_length(v_sub.parse_blocking_issues)
      using errcode = 'P0001';
  end if;

  if coalesce(btrim(v_sub.client_name), '') = '' then
    raise exception 'ORDER_SUBMISSION_INCOMPLETE: a client name is required'
      using errcode = 'P0001';
  end if;

  if coalesce(btrim(v_sub.source_workbook_path), '') = '' then
    raise exception 'ORDER_SUBMISSION_INCOMPLETE: the uploaded workbook is missing'
      using errcode = 'P0001';
  end if;

  if v_sub.source_workbook_path !~
     ('^submissions/' || p_submission_id::text || '/original/[^/]+$') then
    raise exception
      'ORDER_SUBMISSION_BAD_WORKBOOK_PATH: the workbook is not stored under submissions/%/original/', p_submission_id
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'order-files'
      and o.name = v_sub.source_workbook_path
  ) then
    raise exception
      'ORDER_SUBMISSION_WORKBOOK_NOT_STORED: no file exists in order-files at the recorded workbook path'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'order-files'
      and o.name = v_sub.source_workbook_path
      and o.metadata ->> 'mimetype'
          = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) then
    raise exception
      'ORDER_SUBMISSION_WORKBOOK_NOT_XLSX: the stored workbook is not an .xlsx file'
      using errcode = 'P0001';
  end if;

  select count(*) into v_item_count
  from public.order_submission_items where submission_id = p_submission_id;

  if v_item_count = 0 then
    raise exception 'ORDER_SUBMISSION_INCOMPLETE: at least one product line is required'
      using errcode = 'P0001';
  end if;

  select count(*) into v_incomplete
  from public.order_submission_items
  where submission_id = p_submission_id
    and (item_sequence is null or product_name is null);

  if v_incomplete > 0 then
    raise exception
      'ORDER_SUBMISSION_INCOMPLETE: % product line(s) are missing an item sequence or a name',
      v_incomplete
      using errcode = 'P0001';
  end if;

  select count(*), min(i.source_row) into v_bad, v_bad_row
  from public.order_submission_items i
  where i.submission_id = p_submission_id
    and (
      select count(*) from public.order_submission_item_images m
      where m.item_id = i.id and m.role = 'representative'
    ) <> 1;

  if v_bad > 0 then
    raise exception
      'ORDER_SUBMISSION_INCOMPLETE: % product line(s) do not have exactly one representative image (first at row %)',
      v_bad, v_bad_row
      using errcode = 'P0001';
  end if;

  select count(*) into v_bad
  from public.order_submission_item_images m
  where m.submission_id = p_submission_id
    and m.storage_path !~
        ('^submissions/' || p_submission_id::text || '/images/' || m.item_id::text
         || '/' || m.role || '/' || m.position::text || '-' || m.sha256
         || '\.(png|jpg|jpeg|webp)$');

  if v_bad > 0 then
    raise exception
      'ORDER_SUBMISSION_BAD_IMAGE_PATH: % image path(s) do not name this submission and their own product line',
      v_bad
      using errcode = 'P0001';
  end if;

  select count(*), min(m.anchor_row) into v_bad, v_bad_row
  from public.order_submission_item_images m
  where m.submission_id = p_submission_id
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'order-files'
        and o.name = m.storage_path
        and o.metadata ->> 'mimetype' in ('image/png', 'image/jpeg', 'image/webp')
    );

  if v_bad > 0 then
    raise exception
      'ORDER_SUBMISSION_IMAGE_NOT_STORED: % image(s) are missing from storage or are not a PNG, JPEG or WEBP (first anchored at row %)',
      v_bad, v_bad_row
      using errcode = 'P0001';
  end if;

  -- ── The write: one statement on every path ──
  if v_route = 'standard' then
    update public.order_submissions
       set status = 'submitted',
           review_note = null,
           payment_terms = v_pay_terms,
           billing_terms = v_bill_terms,
           advance_condition = 'standard',
           advance_declared_amount = null,
           advance_exception_percent = null,
           advance_exception_reason = null,
           advance_exception_reason_code = null,
           advance_exception_status = null,
           advance_exception_requested_by = null,
           advance_exception_requested_at = null,
           advance_exception_decided_by = null,
           advance_exception_decided_at = null,
           advance_exception_rejection_reason = null,
           advance_exception_decided_grand_total     = null,
           advance_exception_decided_workbook_sha256 = null,
           advance_exception_decided_payment_terms   = null,
           advance_exception_decided_billing_terms   = null,
           advance_exception_decided_verified        = null
     where id = p_submission_id;

  elsif v_keep then
    update public.order_submissions
       set status = 'submitted',
           review_note = null,
           payment_terms = v_pay_terms,
           billing_terms = v_bill_terms,
           advance_declared_amount = null,
           advance_exception_percent = v_percent
     where id = p_submission_id;

  else
    update public.order_submissions
       set status = 'submitted',
           review_note = null,
           payment_terms = v_pay_terms,
           billing_terms = v_bill_terms,
           advance_condition = 'exception',
           advance_declared_amount = null,
           advance_exception_percent = v_percent,
           advance_exception_reason = v_reason,
           advance_exception_reason_code = v_reason_code,
           advance_exception_status = 'pending',
           advance_exception_requested_by = v_actor,
           advance_exception_requested_at = now(),
           advance_exception_decided_by = null,
           advance_exception_decided_at = null,
           advance_exception_rejection_reason = null,
           advance_exception_decided_grand_total     = null,
           advance_exception_decided_workbook_sha256 = null,
           advance_exception_decided_payment_terms   = null,
           advance_exception_decided_billing_terms   = null,
           advance_exception_decided_verified        = null
     where id = p_submission_id;
    v_requested := true;

    -- A take back is decided here and now, by the person taking it back, with
    -- the statement approve_pi_advance_exception itself runs: the exception
    -- guard accepts a decision only on a pending request of a submitted PI,
    -- which the statement above has just made it.
    if v_taken_back then
      update public.order_submissions
         set advance_exception_status = 'approved',
             advance_exception_decided_by = v_actor,
             advance_exception_decided_at = now(),
             advance_exception_rejection_reason = null,
             advance_exception_decided_grand_total     = v_sub.grand_total,
             advance_exception_decided_workbook_sha256 = v_sub.source_workbook_sha256,
             advance_exception_decided_payment_terms   = v_pay_terms,
             advance_exception_decided_billing_terms   = v_bill_terms,
             advance_exception_decided_verified        = v_verified
       where id = p_submission_id;
      v_requested := false;
    end if;
  end if;

  v_meta := jsonb_build_object(
    'advance_condition',  v_route,
    'advance_percent',    case when v_route = 'standard' then v_standard else v_percent end,
    'standard_percent',   v_standard,
    'grand_total',        v_sub.grand_total,
    'advance_base',       v_sub.total_before_gst,
    'total_before_gst',   v_sub.total_before_gst,
    'advance_amount',     v_verified,
    'verified_payment',   v_verified,
    'unverified_payment', v_unverified,
    'attached_payment',   v_attached,
    'attached_percent',   v_attached_percent,
    'required_payment',   v_required,
    'payment_terms',      v_pay_terms,
    'billing_terms',      v_bill_terms
  );

  perform public.log_order_submission_activity(
    p_submission_id, v_actor, 'submitted', v_sub.status, 'submitted', v_note,
    jsonb_build_object('item_count', v_item_count, 'resubmitted', v_sub.status = 'needs_changes')
      || v_meta
      || case when v_taken_back then jsonb_build_object('taken_back', true) else '{}'::jsonb end
  );

  if v_requested then
    perform public.log_order_submission_activity(
      p_submission_id, v_actor, 'advance_exception_requested', v_sub.status, 'submitted', v_reason,
      v_meta || jsonb_build_object('exception_status', 'pending', 'reason_code', v_reason_code)
    );
  end if;

  -- A take back writes the request and its decision as the two events a
  -- reader already knows, both marked taken_back, so the trail shows who
  -- moved the PI on and why.
  if v_taken_back and not v_keep then
    perform public.log_order_submission_activity(
      p_submission_id, v_actor, 'advance_exception_requested', v_sub.status, 'submitted', v_reason,
      v_meta || jsonb_build_object('exception_status', 'pending', 'reason_code', v_reason_code, 'taken_back', true)
    );
    perform public.log_order_submission_activity(
      p_submission_id, v_actor, 'advance_exception_approved', 'submitted', 'submitted', null,
      v_meta || jsonb_build_object('exception_status', 'approved', 'decided_verified', v_verified,
                                   'workbook_sha256', v_sub.source_workbook_sha256, 'taken_back', true)
    );
  end if;

  -- ══ AUTO-APPROVAL, and nothing but the PI decision ════════════════════════
  --
  -- LAST, so that it is unreachable by a PI that failed anything above it.
  -- Every workbook, completeness, image and storage check has already run and
  -- already had its chance to raise; a PI carrying a single blocking issue was
  -- refused hundreds of lines ago and never arrives here. Nothing in this block
  -- re-judges the document — it records a decision about one that has just
  -- been proved submittable.
  --
  -- THE PERMISSION IS ASKED OF THE ENGINE, AT THE MOMENT OF THE CALL. Not of a
  -- role name, not of a column on the record, and not of anything the browser
  -- sent. actor_can_approve_order() — §4's permission-only door, the SAME one
  -- the reviewer's Approve button goes through — resolves auth.uid() against
  -- the four precedence levels every time.
  --
  -- THE ADMIN ROLE IS NOT A BACK DOOR HERE, and that is the whole reason §4
  -- exists. Asking the admin-branching helper would have auto-approved every
  -- administrator's own uploads no matter what the Control Centre said, which
  -- is the defect this file corrects rather than reproduces.
  --
  -- So withdrawing somebody's approve_order stops the very next submission
  -- from being auto-approved, with no cache to wait for and nothing to
  -- redeploy. It rewrites no decision already recorded: a PI approved while
  -- the permission was held keeps its stamp and its trail, because this block
  -- only ever writes forward.
  --
  -- A SECOND STATEMENT, NOT A LONGER FIRST ONE, and that is forced rather than
  -- chosen. order_submissions_guard_pi_approval (20261119000000 §1) CLEARS the
  -- three pi_approved_ columns on any update that moves status, which every
  -- write above does — draft/needs_changes → submitted. Folding the stamp into
  -- those statements would therefore have written it and thrown it away in the
  -- same breath. Stamped here, the guard sees submitted → submitted and applies
  -- its other rule instead: the decision must be bound to the submission it was
  -- made against.
  --
  -- WHICH IS WHY submitted_at IS READ BACK. It is assigned by the status
  -- transition trigger from the transaction clock and is deliberately not
  -- something any caller can supply, so the only way to bind the decision to
  -- this submission is to ask the row what the trigger wrote.
  --
  -- THE TRAIL SAYS BOTH THINGS. 'submitted' was logged above with this actor as
  -- the uploader; 'pi_approved' is logged here with this actor as the approver,
  -- carrying auto_approved = true so a reader can tell a decision that was
  -- taken from one that was merely implied. Requirement and consequence: on an
  -- auto-approved PI the uploader and the approver are the same person, and the
  -- history says so in two separate events rather than pretending otherwise.
  v_can_approve := public.actor_can_approve_order();

  if v_can_approve then
    select submitted_at into v_submitted_at
    from public.order_submissions
    where id = p_submission_id;

    v_pi_now := now();

    update public.order_submissions
       set pi_approved_by            = v_actor,
           pi_approved_at            = v_pi_now,
           pi_approved_submission_at = v_submitted_at
     where id = p_submission_id;

    v_auto_approved := true;

    perform public.log_order_submission_activity(
      p_submission_id, v_actor, 'pi_approved', 'submitted', 'submitted', null,
      jsonb_build_object(
        'approved_submission_at', v_submitted_at,
        'order_created',          false,
        'auto_approved',          true,
        'submitted_by',           v_actor
      )
    );
  end if;

  return jsonb_build_object(
    'id',                  p_submission_id,
    'status',              'submitted',
    'item_count',          v_item_count,
    'payment_route',       v_route,
    'verified_payment',    v_verified,
    'unverified_payment',  v_unverified,
    'attached_payment',    v_attached,
    'required_payment',    v_required,
    'exception_requested', v_requested,
    -- Added by 20261224000000. Additive: every key above is unchanged, so a
    -- caller that reads only exception_requested is unaffected.
    'pi_auto_approved',    v_auto_approved,
    'pi_approved_at',      v_pi_now,
    -- Added by 20271030000000: the exception was approved by this call.
    'exception_taken_back', v_taken_back and not v_keep
  );
end;
$$;

-- The replacement kept the privileges, security and search_path it had.
do $check$
declare
  v_before take_back_acl_before%rowtype;
  v_def    text := pg_get_functiondef('public.submit_pi_for_review_internal(uuid, text, text, text, text)'::regprocedure);
begin
  select * into v_before from take_back_acl_before;
  if not exists (
    select 1 from pg_proc p
     where p.oid = 'public.submit_pi_for_review_internal(uuid, text, text, text, text)'::regprocedure
       and p.proacl::text is not distinct from v_before.acl
       and p.prosecdef = v_before.secdef
       and p.proconfig::text is not distinct from v_before.config
  ) then
    raise exception 'DRAFT WITHOUT PAYMENT: submit_pi_for_review_internal lost its privileges, security or search_path';
  end if;
  if position('v_taken_back := true' in v_def) = 0
     or position('if v_sub.status = ''draft'' and public.is_orders_owner() then' in v_def) = 0
     or position('ORDER_SUBMISSION_ADVANCE_NOT_OWNER' in v_def) = 0 then
    raise exception 'DRAFT WITHOUT PAYMENT: submit_pi_for_review_internal is not the definition this migration wrote';
  end if;
end $check$;

drop table if exists pg_temp.take_back_acl_before;
