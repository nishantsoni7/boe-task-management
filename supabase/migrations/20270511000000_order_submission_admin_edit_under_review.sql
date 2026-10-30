-- ═══════════════════════════════════════════════════════════════════════════
-- 20270511000000  A PI WITH MANAGEMENT IS LOCKED FOR SALES, NOT FOR AN ADMIN
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-10-30: "the PI should be locked for sales team only and not for
-- admin." An admin reviewing a PI must be able to put it right without sending
-- it back.
--
-- Client details, terms, fabric, dates and the billing percentage already let
-- an active admin through after submission, with a reason. These did not:
--
--   save_order_submission_internal_details   dates, middleman commission
--   set_order_submission_sales_details       salesperson, lead source
--   set_order_submission_highlight_remark    order highlight
--   set_order_submission_sample_type         sample choice
--   the Client PO and Design Files           no way in after submission
--
-- ── WHAT THIS DELIBERATELY DOES NOT DO ──────────────────────────────────────
--
-- IT DOES NOT WIDEN can_edit_order_submission(). That stays the owner rule, as
-- 20260927000000 requires: it also gates items, images, the workbook and
-- submission itself. The new authority is its own predicate, adopted by each
-- door by name, and it ends the moment the PI leaves 'submitted'.
--
-- IT REACHES NO PI THAT IS AN ORDER. Once an Order exists a PI changes only as
-- a new version. Nor does it add anything for a reviewer who is not an admin.
--
-- IT ERASES NOTHING. order_document_submission_files is append-only, so the
-- files are never edited in place: a change retires the set on show and records
-- the new one, and the old set stays in the history.
--
-- A REASON IS ASKED WHERE EVERY OTHER DOOR ASKS ONE: the dates, commission,
-- salesperson and lead source. The two doors gain p_reason, and their old
-- signatures are dropped so that exactly one of each exists (PGRST203). A
-- caller that sends no reason keeps working: the owner's path ignores it.
-- The highlight, the sample choice and the files ask none (owner, 2026-10-30);
-- the activity trail records who and when.
--
-- An admin's change leaves Sales' confirmation of the internal details as it
-- stands: after submission the activity trail is the record.
--
-- No client document prints any of these. No notification is added.
--
-- ROLLBACK: restate the four doors from 20270122000000, 20270211000000,
-- 20270210000000 and 20270320000000, can_upload_pi_document_file from
-- 20270112000000, and drop the two new functions. No row needs changing:
-- document submissions already recorded stay valid.


-- ═══ 1. The authority ═══════════════════════════════════════════════════════

create or replace function public.can_amend_order_submission_under_review(p_submission_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.can_admin_edit_order_submission(p_submission_id), false)
     and exists (
       select 1 from public.order_submissions s
       where s.id = p_submission_id
         and s.status = 'submitted'
         and s.order_id is null
     );
$$;
revoke execute on function public.can_amend_order_submission_under_review(uuid) from public, anon;
grant  execute on function public.can_amend_order_submission_under_review(uuid) to authenticated;
comment on function public.can_amend_order_submission_under_review(uuid) is
  'True when the caller is an active admin and the PI is with management: submitted, and not yet an Order. Separate from can_edit_order_submission, which stays the owner rule. A PI is locked for Sales while with management, not for an admin. 20270511000000.';


-- ═══ 2. The highlight and the sample choice ═════════════════════════════════

create or replace function public.set_order_submission_highlight_remark(
  p_submission_id    uuid,
  p_remark           text,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor   uuid := auth.uid();
  v_sub     public.order_submissions%rowtype;
  v_remark  text := nullif(btrim(coalesce(p_remark, '')), '');
  v_version integer;
begin
  if v_actor is null then
    raise exception 'ORDER_SUBMISSION_NOT_AUTHENTICATED: you must be signed in'
      using errcode = '42501';
  end if;

  if v_remark is not null and char_length(v_remark) > 1000 then
    raise exception 'ORDER_SUBMISSION_REMARK_TOO_LONG: the highlight remark can be at most 1000 characters'
      using errcode = 'P0001';
  end if;

  select * into v_sub from public.order_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'ORDER_SUBMISSION_NOT_FOUND: submission % not found', p_submission_id
      using errcode = 'P0002';
  end if;

  -- Owner (or an active admin) while the PI is a draft or returned, and never
  -- once it has an Order. An active admin also while it is with management.
  if not (public.can_edit_order_submission(p_submission_id)
          or public.can_amend_order_submission_under_review(p_submission_id)) then
    raise exception
      'ORDER_SUBMISSION_NOT_EDITABLE: the highlight remark can be changed only while the PI is a draft or returned for changes'
      using errcode = '42501';
  end if;

  if p_expected_version is not null and v_sub.row_version is distinct from p_expected_version then
    raise exception
      'ORDER_SUBMISSION_STALE: this PI changed while you were editing it. Reopen it and apply your change again.'
      using errcode = 'P0001';
  end if;

  if v_remark is not distinct from v_sub.order_highlight_remark then
    return jsonb_build_object('submission_id', p_submission_id, 'changed', false,
      'row_version', v_sub.row_version);
  end if;

  update public.order_submissions set
    order_highlight_remark = v_remark,
    row_version            = row_version + 1,
    updated_at             = now()
  where id = p_submission_id
  returning row_version into v_version;

  perform public.log_order_submission_activity(
    p_submission_id, v_actor, 'internal_details_updated', v_sub.status, v_sub.status, null,
    jsonb_build_object(
      'changed', '{}'::jsonb,
      'fields', 1,
      'commission_changed', false,
      'highlight_remark_changed', true,
      'confirmed', false, 'stage', v_sub.status)
  );

  return jsonb_build_object('submission_id', p_submission_id, 'changed', true, 'row_version', v_version);
end;
$$;

revoke all    on function public.set_order_submission_highlight_remark(uuid, text, integer) from public, anon;
grant  execute on function public.set_order_submission_highlight_remark(uuid, text, integer) to authenticated;

comment on function public.set_order_submission_highlight_remark(uuid, text, integer) is
  'Sets (or clears, with blank) a PI''s internal order highlight remark while it is a draft or returned, by its owner or an active admin, and by an active admin while it is with management. Trimmed; 1000 characters at most. Bumps row_version; logs internal_details_updated with highlight_remark_changed, never the text. 20270210000000, 20270511000000.';

create or replace function public.set_order_submission_sample_type(
  p_submission_id    uuid,
  p_sample_type      text,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor   uuid := auth.uid();
  v_sub     public.order_submissions%rowtype;
  v_type    text := nullif(btrim(coalesce(p_sample_type, '')), '');
  v_version integer;
begin
  if v_actor is null then
    raise exception 'ORDER_SUBMISSION_NOT_AUTHENTICATED: you must be signed in'
      using errcode = '42501';
  end if;

  if v_type is not null and v_type not in ('sampling_needed', 'sample_order') then
    raise exception 'ORDER_SUBMISSION_SAMPLE_TYPE_INVALID: choose sampling needed, sample order, or none'
      using errcode = 'P0001';
  end if;

  select * into v_sub from public.order_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'ORDER_SUBMISSION_NOT_FOUND: submission % not found', p_submission_id
      using errcode = 'P0002';
  end if;

  -- Owner (or an active admin) while the PI is a draft or returned, and never
  -- once it has an Order — the Order has its own writer. An active admin also
  -- while it is with management.
  if not (public.can_edit_order_submission(p_submission_id)
          or public.can_amend_order_submission_under_review(p_submission_id)) then
    raise exception
      'ORDER_SUBMISSION_NOT_EDITABLE: the sample choice can be changed here only while the PI is a draft or returned for changes'
      using errcode = '42501';
  end if;

  if p_expected_version is not null and v_sub.row_version is distinct from p_expected_version then
    raise exception
      'ORDER_SUBMISSION_STALE: this PI changed while you were editing it. Reopen it and apply your change again.'
      using errcode = 'P0001';
  end if;

  if v_type is not distinct from v_sub.sample_type then
    return jsonb_build_object('submission_id', p_submission_id, 'changed', false,
      'row_version', v_sub.row_version);
  end if;

  update public.order_submissions set
    sample_type = v_type,
    row_version = row_version + 1,
    updated_at  = now()
  where id = p_submission_id
  returning row_version into v_version;

  perform public.log_order_submission_activity(
    p_submission_id, v_actor, 'internal_details_updated', v_sub.status, v_sub.status, null,
    jsonb_build_object(
      'changed', jsonb_build_object('sample_type', jsonb_build_object('from', v_sub.sample_type, 'to', v_type)),
      'fields', 1,
      'commission_changed', false,
      'sample_type_changed', true,
      'confirmed', false, 'stage', v_sub.status)
  );

  return jsonb_build_object('submission_id', p_submission_id, 'changed', true, 'row_version', v_version);
end;
$$;

revoke all    on function public.set_order_submission_sample_type(uuid, text, integer) from public, anon;
grant  execute on function public.set_order_submission_sample_type(uuid, text, integer) to authenticated;

comment on function public.set_order_submission_sample_type(uuid, text, integer) is
  'Sets (or clears, with blank) a PI''s sample choice while it is a draft or returned, by its owner or an active admin, and by an active admin while it is with management. Bumps row_version; logs internal_details_updated with sample_type_changed. 20270320000000, 20270511000000.';


-- ═══ 3. The salesperson and lead source, now with a reason ══════════════════

drop function if exists public.set_order_submission_sales_details(uuid, uuid, text, integer);

create or replace function public.set_order_submission_sales_details(
  p_submission_id    uuid,
  p_salesperson_id   uuid,
  p_lead_source      text,
  p_expected_version integer,
  p_reason           text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor   uuid := auth.uid();
  v_sub     public.order_submissions%rowtype;
  v_lead    text := nullif(btrim(coalesce(p_lead_source, '')), '');
  v_version integer;
  v_is_owner boolean;
  v_reason  text;
begin
  if v_actor is null then
    raise exception 'ORDER_SUBMISSION_NOT_AUTHENTICATED: you must be signed in'
      using errcode = '42501';
  end if;

  if v_lead is not null and v_lead not in ('reference', 'repeat_customer', 'whatsapp', 'instagram', 'website') then
    raise exception 'ORDER_CONFIRMATION_LEAD_SOURCE_INVALID: that lead source is not one BOE records'
      using errcode = 'P0001';
  end if;

  if p_salesperson_id is not null and not exists (select 1 from public.users where id = p_salesperson_id) then
    raise exception 'ORDER_CONFIRMATION_SALESPERSON_UNKNOWN: that salesperson is not a BOE user'
      using errcode = 'P0001';
  end if;

  select * into v_sub from public.order_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'ORDER_SUBMISSION_NOT_FOUND: submission % not found', p_submission_id
      using errcode = 'P0002';
  end if;

  v_is_owner := public.can_edit_order_submission(p_submission_id);
  if not (v_is_owner or public.can_amend_order_submission_under_review(p_submission_id)) then
    raise exception
      'ORDER_SUBMISSION_NOT_EDITABLE: the salesperson and lead source can be changed here only while the PI is a draft or returned for changes'
      using errcode = '42501';
  end if;

  if p_expected_version is not null and v_sub.row_version is distinct from p_expected_version then
    raise exception
      'ORDER_SUBMISSION_STALE: this PI changed while you were editing it. Reopen it and apply your change again.'
      using errcode = 'P0001';
  end if;

  -- An active admin changing a PI that is with management says why, as every
  -- other door after submission asks.
  if not v_is_owner then
    v_reason := nullif(btrim(coalesce(p_reason, '')), '');
    if v_reason is null then
      raise exception 'ORDER_SUBMISSION_REASON_REQUIRED: editing a submitted PI needs a reason'
        using errcode = 'P0001';
    end if;
    if length(v_reason) > 500 then
      raise exception 'ORDER_SUBMISSION_REASON_TOO_LONG: the reason may be at most 500 characters'
        using errcode = 'P0001';
    end if;
  end if;

  if p_salesperson_id is not distinct from v_sub.salesperson_id and v_lead is not distinct from v_sub.lead_source then
    return jsonb_build_object('submission_id', p_submission_id, 'changed', false, 'row_version', v_sub.row_version);
  end if;

  update public.order_submissions set
    salesperson_id = p_salesperson_id,
    lead_source    = v_lead,
    row_version    = row_version + 1,
    updated_at     = now()
  where id = p_submission_id
  returning row_version into v_version;

  perform public.log_order_submission_activity(
    p_submission_id, v_actor, 'internal_details_updated', v_sub.status, v_sub.status, v_reason,
    jsonb_build_object(
      'changed', '{}'::jsonb,
      'fields', (case when p_salesperson_id is distinct from v_sub.salesperson_id then 1 else 0 end)
              + (case when v_lead is distinct from v_sub.lead_source then 1 else 0 end),
      'commission_changed', false,
      'sales_details_changed', true,
      'confirmed', false, 'stage', v_sub.status)
  );

  return jsonb_build_object('submission_id', p_submission_id, 'changed', true, 'row_version', v_version);
end;
$$;

revoke all    on function public.set_order_submission_sales_details(uuid, uuid, text, integer, text) from public, anon;
grant  execute on function public.set_order_submission_sales_details(uuid, uuid, text, integer, text) to authenticated;

comment on function public.set_order_submission_sales_details(uuid, uuid, text, integer, text) is
  'Sets a PI''s salesperson (users.id) and lead source while it is a draft or returned, by its owner or an active admin, and by an active admin with a reason while it is with management. Full state; null clears. Validates the user exists and the lead source is one of the five. Bumps row_version; logs internal_details_updated with sales_details_changed. 20270211000000, 20270511000000.';


-- ═══ 4. The dates and the commission, now with a reason ═════════════════════

drop function if exists public.save_order_submission_internal_details(uuid, jsonb, integer, boolean);

create or replace function public.save_order_submission_internal_details(
  p_submission_id    uuid,
  p_details          jsonb,
  p_expected_version integer,
  p_confirm          boolean,
  p_reason           text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor    uuid := auth.uid();
  v_sub      public.order_submissions%rowtype;
  v_key      text;
  v_text     text;
  v_confirm  date;
  v_due      date;
  v_answer   text;
  v_who      text;
  v_basis    text;
  v_amount   numeric;
  v_percent  numeric;
  v_of       text;
  v_had      public.order_submission_middleman_commissions%rowtype;
  -- DATE changes, from/to — the activity entry carries these.
  v_changes  jsonb := '{}'::jsonb;
  -- Whether the COMMISSION changed. The entry says only that: the activity
  -- trail is readable by everyone who can see the Order, so no commission value
  -- (answer, recipient, basis, amount, percentage or base) is ever written to it.
  v_commission_changed boolean;
  v_version  integer;
  v_problem  text;
  v_stamp    boolean;
  v_is_owner boolean;
  v_reason   text;
  c_keys constant text[] := array[
    'order_confirmation_date', 'due_date', 'middleman_commission', 'middleman_recipient',
    'middleman_commission_basis', 'middleman_commission_amount',
    'middleman_commission_percent', 'middleman_commission_percent_of'];
begin
  if v_actor is null then
    raise exception 'ORDER_SUBMISSION_NOT_AUTHENTICATED: you must be signed in'
      using errcode = '42501';
  end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception 'ORDER_SUBMISSION_BAD_FIELDS: a JSON object of answers is required'
      using errcode = 'P0001';
  end if;
  for v_key in select jsonb_object_keys(p_details) loop
    if not (v_key = any (c_keys)) then
      raise exception 'ORDER_SUBMISSION_UNKNOWN_FIELD: % is not an internal detail', v_key
        using errcode = 'P0001';
    end if;
    if jsonb_typeof(p_details -> v_key) not in ('string', 'number', 'null') then
      raise exception 'ORDER_SUBMISSION_BAD_FIELD_TYPE: % must be text, a number or null', v_key
        using errcode = 'P0001';
    end if;
  end loop;

  select * into v_sub from public.order_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'ORDER_SUBMISSION_NOT_FOUND: submission % not found', p_submission_id
      using errcode = 'P0002';
  end if;

  -- Owner (or an active admin) while the PI is a draft or returned, and never
  -- once it has an Order — exactly can_edit_order_submission's answer. An
  -- active admin also while it is with management.
  v_is_owner := public.can_edit_order_submission(p_submission_id);
  if not (v_is_owner or public.can_amend_order_submission_under_review(p_submission_id)) then
    raise exception
      'ORDER_SUBMISSION_NOT_EDITABLE: the internal details can be changed only while the PI is a draft or returned for changes'
      using errcode = '42501';
  end if;

  if p_expected_version is not null and v_sub.row_version is distinct from p_expected_version then
    raise exception
      'ORDER_SUBMISSION_STALE: this PI changed while you were editing it. Reopen it and apply your change again.'
      using errcode = 'P0001';
  end if;

  -- An active admin changing a PI that is with management says why, as every
  -- other door after submission asks.
  if not v_is_owner then
    v_reason := nullif(btrim(coalesce(p_reason, '')), '');
    if v_reason is null then
      raise exception 'ORDER_SUBMISSION_REASON_REQUIRED: editing a submitted PI needs a reason'
        using errcode = 'P0001';
    end if;
    if length(v_reason) > 500 then
      raise exception 'ORDER_SUBMISSION_REASON_TOO_LONG: the reason may be at most 500 characters'
        using errcode = 'P0001';
    end if;
  end if;

  -- The commission as it stands (all-null when never saved). The PI row lock
  -- above already serialises every writer of it: this RPC is the only one.
  select * into v_had from public.order_submission_middleman_commissions
   where submission_id = p_submission_id;

  -- ── Dates ──
  foreach v_key in array array['order_confirmation_date', 'due_date'] loop
    v_text := nullif(btrim(coalesce(p_details ->> v_key, '')), '');
    if v_text is not null then
      if v_text !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'ORDER_SUBMISSION_BAD_DATE: % must be a calendar date in YYYY-MM-DD form', v_key
          using errcode = 'P0001';
      end if;
      begin
        perform v_text::date;
      exception when others then
        raise exception 'ORDER_SUBMISSION_BAD_DATE: % must be a calendar date in YYYY-MM-DD form', v_key
          using errcode = 'P0001';
      end;
    end if;
    if v_key = 'order_confirmation_date' then v_confirm := v_text::date; else v_due := v_text::date; end if;
  end loop;
  if v_confirm is not null and v_due is not null and v_due < v_confirm then
    raise exception
      'ORDER_SUBMISSION_DUE_BEFORE_CONFIRMATION: the due date (%) cannot be before the order confirmation date (%)',
      v_due, v_confirm
      using errcode = 'P0001';
  end if;

  -- ── The middleman answer ──
  v_answer := nullif(btrim(lower(coalesce(p_details ->> 'middleman_commission', ''))), '');
  v_who    := nullif(btrim(coalesce(p_details ->> 'middleman_recipient', '')), '');
  v_basis  := nullif(btrim(lower(coalesce(p_details ->> 'middleman_commission_basis', ''))), '');
  v_of     := nullif(btrim(lower(coalesce(p_details ->> 'middleman_commission_percent_of', ''))), '');
  begin
    v_amount  := nullif(btrim(coalesce(p_details ->> 'middleman_commission_amount', '')), '')::numeric;
    v_percent := nullif(btrim(coalesce(p_details ->> 'middleman_commission_percent', '')), '')::numeric;
  exception when others then
    raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the commission amount and percentage must be numbers'
      using errcode = 'P0001';
  end;

  if v_answer is not null and v_answer not in ('yes', 'no') then
    raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: answer Yes or No'
      using errcode = 'P0001';
  end if;
  if coalesce(v_answer, '') <> 'yes'
     and (v_who is not null or v_basis is not null or v_amount is not null
          or v_percent is not null or v_of is not null) then
    raise exception
      'ORDER_SUBMISSION_COMMISSION_CONTRADICTION: commission details are given only when the answer is Yes'
      using errcode = 'P0001';
  end if;
  if v_who is not null and char_length(v_who) > 200 then
    raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the recipient may be at most 200 characters'
      using errcode = 'P0001';
  end if;
  if v_basis is not null and v_basis not in ('amount', 'percent') then
    raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: give the commission as an amount or a percentage'
      using errcode = 'P0001';
  end if;
  if (v_basis is distinct from 'amount' and v_amount is not null)
     or (v_basis is distinct from 'percent' and (v_percent is not null or v_of is not null)) then
    raise exception
      'ORDER_SUBMISSION_COMMISSION_CONTRADICTION: send the amount for an amount, or the percentage and its base for a percentage — not both'
      using errcode = 'P0001';
  end if;
  if v_amount is not null then
    if v_amount = 'NaN'::numeric or v_amount <= 0 then
      raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the commission amount must be more than zero'
        using errcode = 'P0001';
    end if;
    if v_amount <> round(v_amount, 2) then
      raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the commission amount may have at most two decimal places'
        using errcode = 'P0001';
    end if;
    if v_sub.grand_total is not null and v_amount > v_sub.grand_total then
      raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the commission amount cannot exceed the grand total of %',
        v_sub.grand_total
        using errcode = 'P0001';
    end if;
  end if;
  if v_percent is not null then
    if v_percent = 'NaN'::numeric or v_percent <= 0 or v_percent > 100 then
      raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the commission percentage must be more than 0 and at most 100'
        using errcode = 'P0001';
    end if;
    if v_percent <> round(v_percent, 3) then
      raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: the commission percentage may have at most three decimal places'
        using errcode = 'P0001';
    end if;
  end if;
  if v_of is not null
     and v_of not in ('gross_product_amount', 'subtotal_after_discount', 'total_before_gst', 'grand_total') then
    raise exception 'ORDER_SUBMISSION_COMMISSION_INVALID: % is not a figure a commission can be a percentage of', v_of
      using errcode = 'P0001';
  end if;

  -- ── What changed ──
  if v_confirm is distinct from v_sub.order_confirmation_date then
    v_changes := v_changes || jsonb_build_object('order_confirmation_date',
      jsonb_build_object('from', v_sub.order_confirmation_date, 'to', v_confirm));
  end if;
  if v_due is distinct from v_sub.due_date then
    v_changes := v_changes || jsonb_build_object('due_date',
      jsonb_build_object('from', v_sub.due_date, 'to', v_due));
  end if;
  v_commission_changed :=
       v_answer  is distinct from v_had.middleman_commission
    or v_who     is distinct from v_had.middleman_recipient
    or v_basis   is distinct from v_had.middleman_commission_basis
    or v_amount  is distinct from v_had.middleman_commission_amount
    or v_percent is distinct from v_had.middleman_commission_percent
    or v_of      is distinct from v_had.middleman_commission_percent_of;

  -- A confirm stamps even when nothing changed — "I have looked, and these are
  -- right" is the point. A plain save with nothing changed writes nothing.
  v_stamp := coalesce(p_confirm, false);
  if v_changes = '{}'::jsonb and not v_commission_changed and not v_stamp then
    return jsonb_build_object('submission_id', p_submission_id, 'changed', false,
      'confirmed', v_sub.internal_details_confirmed_at is not null, 'row_version', v_sub.row_version);
  end if;

  if v_commission_changed then
    insert into public.order_submission_middleman_commissions as c (
      submission_id, middleman_commission, middleman_recipient, middleman_commission_basis,
      middleman_commission_amount, middleman_commission_percent, middleman_commission_percent_of,
      updated_at, updated_by)
    values (p_submission_id, v_answer, v_who, v_basis, v_amount, v_percent, v_of, now(), v_actor)
    on conflict (submission_id) do update set
      middleman_commission            = excluded.middleman_commission,
      middleman_recipient             = excluded.middleman_recipient,
      middleman_commission_basis      = excluded.middleman_commission_basis,
      middleman_commission_amount     = excluded.middleman_commission_amount,
      middleman_commission_percent    = excluded.middleman_commission_percent,
      middleman_commission_percent_of = excluded.middleman_commission_percent_of,
      updated_at                      = excluded.updated_at,
      updated_by                      = excluded.updated_by;
  end if;

  if v_stamp then
    perform set_config('boe.pi_internal_details_confirm', p_submission_id::text, true);
  end if;

  -- A DRAFT save that changes anything clears an earlier confirmation, so Sales
  -- confirms again before submitting; a confirm stamps it. An admin's change to
  -- a PI with management leaves Sales' confirmation as it stands: the activity
  -- trail is the record there, as the guard above this door already holds.
  update public.order_submissions set
    order_confirmation_date         = v_confirm,
    due_date                        = v_due,
    internal_details_confirmed_at   = case when v_stamp then now()
                                           when v_is_owner then null
                                           else internal_details_confirmed_at end,
    internal_details_confirmed_by   = case when v_stamp then v_actor
                                           when v_is_owner then null
                                           else internal_details_confirmed_by end,
    row_version                     = row_version + 1,
    updated_at                      = now()
  where id = p_submission_id
  returning row_version into v_version;

  if v_stamp then
    -- Complete, or nothing is written: the stamp must never sit on answers
    -- that are not all there.
    v_problem := public.order_submission_internal_details_problem(p_submission_id);
    if v_problem is not null then
      raise exception 'ORDER_SUBMISSION_INCOMPLETE: %', v_problem using errcode = 'P0001';
    end if;
    perform set_config('boe.pi_internal_details_confirm', '', true);
  end if;

  perform public.log_order_submission_activity(
    p_submission_id, v_actor, 'internal_details_updated', v_sub.status, v_sub.status, v_reason,
    -- Dates from/to; the commission only as a yes/no that it changed.
    jsonb_build_object(
      'changed', v_changes,
      'fields', (select count(*) from jsonb_object_keys(v_changes)) + case when v_commission_changed then 1 else 0 end,
      'commission_changed', v_commission_changed,
      'confirmed', v_stamp, 'stage', v_sub.status)
  );

  return jsonb_build_object('submission_id', p_submission_id,
    'changed', v_changes <> '{}'::jsonb or v_commission_changed,
    'confirmed', v_stamp,
    'row_version', v_version);
end;
$$;

revoke execute on function public.save_order_submission_internal_details(uuid, jsonb, integer, boolean, text) from public, anon;
grant  execute on function public.save_order_submission_internal_details(uuid, jsonb, integer, boolean, text) to authenticated;
comment on function public.save_order_submission_internal_details(uuid, jsonb, integer, boolean, text) is
  'Saves a PI''s INTERNAL details — the app confirmation and due dates (on order_submissions) and the middleman commission answer (order_submission_middleman_commissions) — while it is a draft or returned, by its owner or an active admin, and by an active admin with a reason while it is with management. Full state, not a patch. p_confirm stamps internal_details_confirmed_at/by and requires the answers to be complete; any other change by the owner clears the stamp, and an admin''s change to a PI with management keeps it. The activity entry records date changes from/to and only whether the commission changed — never a commission value. Never printed on a client document. 20270122000000, 20270511000000.';


-- ═══ 5. The Client PO and Design Files ══════════════════════════════════════
--
-- The upload rule gains the admin, on a PI with management, under a new
-- document submission id. Sealed on send as before.

create or replace function public.can_upload_pi_document_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.order_pi_document_key_parts(p_name) k
    where (public.can_write_order_submission_file(k.pi_submission_id)
           or public.can_amend_order_submission_under_review(k.pi_submission_id))
      and not exists (select 1 from public.order_document_submissions s where s.id = k.submission_id)
  );
$$;
revoke execute on function public.can_upload_pi_document_file(text) from public, anon;
grant  execute on function public.can_upload_pi_document_file(text) to authenticated;

-- p_replaces: the set the screen is showing, null when there is none. Refused
-- when another change got there first, so a stale screen cannot undo it.
-- p_files: the WHOLE new set, [{"path": "...", "file_name": "..."}]: each key
-- is a new upload under p_document_submission_id or a file the set on show
-- already carries. Empty: the PI goes on with no files.

create or replace function public.amend_order_submission_documents(
  p_submission_id           uuid,
  p_replaces                uuid,
  p_document_submission_id  uuid,
  p_files                   jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor    uuid := public.assert_order_submission_actor();
  v_current  public.order_document_submissions%rowtype;
  v_file     jsonb;
  v_path     text;
  v_name     text;
  v_parts    record;
  v_obj      record;
  v_design   boolean := false;
  v_po       boolean := false;
  v_sha      text;
  v_n        integer;
begin
  if p_files is null or jsonb_typeof(p_files) <> 'array' then
    raise exception 'ORDER_DOCUMENT_FILES_INVALID: files must be a list (empty when none are left)' using errcode = 'P0001';
  end if;
  v_n := jsonb_array_length(p_files);
  if v_n > 25 then
    raise exception 'ORDER_DOCUMENT_TOO_MANY_FILES: at most 25 files per submission' using errcode = 'P0001';
  end if;
  if v_n > 0 and p_document_submission_id is null then
    raise exception 'ORDER_DOCUMENT_SUBMISSION_INVALID: a document submission id is required with files' using errcode = 'P0001';
  end if;

  perform 1 from public.order_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'ORDER_SUBMISSION_NOT_FOUND: submission % not found', p_submission_id
      using errcode = 'P0002';
  end if;

  if not public.can_amend_order_submission_under_review(p_submission_id) then
    raise exception 'ORDER_SUBMISSION_NOT_EDITABLE: only an active admin can change the files of a PI with management'
      using errcode = '42501';
  end if;

  select * into v_current from public.order_document_submissions s
   where s.stage = 'initial' and s.pi_submission_id = p_submission_id and s.status = 'pending_admin'
   for update;
  if v_current.id is distinct from p_replaces then
    raise exception 'ORDER_DOCUMENT_STALE: these files changed while you were looking at them. Refresh and try again.'
      using errcode = 'P0001';
  end if;

  -- The categories, from the keys; every key must belong to THIS PI.
  for v_file in select * from jsonb_array_elements(p_files) loop
    v_path := v_file->>'path';
    select * into v_parts from public.order_pi_document_key_parts(v_path);
    if v_parts.pi_submission_id is null or v_parts.pi_submission_id <> p_submission_id then
      raise exception 'ORDER_DOCUMENT_FILE_PATH_INVALID: % is not a file of this PI', coalesce(v_path, '(none)')
        using errcode = 'P0001';
    end if;
    if v_parts.submission_id <> p_document_submission_id and not exists (
         select 1 from public.order_document_submission_files f
          where f.storage_path = v_path and f.submission_id = v_current.id) then
      raise exception 'ORDER_DOCUMENT_FILE_PATH_INVALID: % is neither new here nor a file this PI carries', v_path
        using errcode = 'P0001';
    end if;
    if v_parts.category = 'design_files' then v_design := true; else v_po := true; end if;
  end loop;
  if (select count(*) from jsonb_array_elements(p_files) e where split_part(e->>'path', '/', 4) = 'client_po') > 5 then
    raise exception 'ORDER_DOCUMENT_TOO_MANY_FILES: at most 5 Client PO files per submission' using errcode = 'P0001';
  end if;
  if (select count(distinct e->>'path') from jsonb_array_elements(p_files) e) <> v_n then
    raise exception 'ORDER_DOCUMENT_FILE_DUPLICATE: a file is listed twice' using errcode = 'P0001';
  end if;

  if v_n > 0 then
    if exists (select 1 from public.order_document_submissions where id = p_document_submission_id) then
      raise exception 'ORDER_DOCUMENT_SUBMISSION_EXISTS: this submission was already sent' using errcode = 'P0001';
    end if;
    for v_file in select * from jsonb_array_elements(p_files) loop
      v_path := v_file->>'path';
      v_name := nullif(btrim(coalesce(v_file->>'file_name', '')), '');
      if v_name is null or char_length(v_name) > 200 then
        raise exception 'ORDER_DOCUMENT_FILE_NAME_INVALID: every file needs a name of at most 200 characters' using errcode = 'P0001';
      end if;
      select o.id, o.owner_id, (o.metadata->>'mimetype') as mime, (o.metadata->>'size')::bigint as size
        into v_obj from storage.objects o where o.bucket_id = 'order-files' and o.name = v_path;
      if not found then
        raise exception 'ORDER_DOCUMENT_FILE_MISSING: % was not uploaded', v_name using errcode = 'P0001';
      end if;
      -- A NEW file must be the caller's own upload; a carried one was checked
      -- when it was first submitted.
      if split_part(v_path, '/', 3) = p_document_submission_id::text and v_obj.owner_id is distinct from v_actor::text then
        raise exception 'ORDER_DOCUMENT_FILE_NOT_YOURS: % was uploaded by somebody else', v_name using errcode = '42501';
      end if;
      if v_obj.mime is null or v_obj.mime not in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp') then
        raise exception 'ORDER_DOCUMENT_FILE_TYPE: % must be a PDF, PNG, JPEG or WebP file', v_name using errcode = 'P0001';
      end if;
      if v_obj.size is null or v_obj.size <= 0 or v_obj.size > 10485760 then
        raise exception 'ORDER_DOCUMENT_FILE_SIZE: % must be between 1 byte and 10 MB', v_name using errcode = 'P0001';
      end if;
    end loop;

    select encode(sha256(convert_to(string_agg(
             split_part(o.name, '/', 4) || '|' || o.name || '|' || o.id::text || '|'
               || (o.metadata->>'size') || '|' || (o.metadata->>'mimetype'),
             E'\n' order by o.name), 'UTF8')), 'hex')
      into v_sha
      from jsonb_array_elements(p_files) e
      join storage.objects o on o.bucket_id = 'order-files' and o.name = e->>'path';
  end if;

  -- The set on show is retired first: one open initial submission per PI. It
  -- stays in the history, and a return of the PI does not offer it again.
  if v_current.id is not null then
    perform set_config('boe.order_document_pi_link', 'on', true);
    update public.order_document_submissions
       set status = 'rejected_admin', admin_decided_by = v_actor, admin_decided_at = now(),
           admin_reason = 'Replaced by an administrator while the PI was with management.'
     where id = v_current.id;
    perform public.order_document_log_event(v_current.id, null, v_actor, 'admin_rejected', 'pending_admin', 'rejected_admin',
      'Replaced by an administrator while the PI was with management.');
    perform set_config('boe.order_document_pi_link', '', true);
  end if;

  if v_n > 0 then
    insert into public.order_document_submissions
      (id, stage, order_id, pi_submission_id, includes_design_files, includes_client_po, design_mode, note,
       status, snapshot_sha256, file_count, resubmission_of, submitted_by)
    values
      (p_document_submission_id, 'initial', null, p_submission_id, v_design, v_po,
       case when v_design then 'add' end, null,
       'pending_admin', v_sha, v_n, v_current.id, v_actor);

    insert into public.order_document_submission_files
      (submission_id, category, storage_path, storage_object_id, file_name, mime_type, size_bytes)
    select p_document_submission_id, split_part(o.name, '/', 4), o.name, o.id, btrim(e->>'file_name'),
           o.metadata->>'mimetype', (o.metadata->>'size')::bigint
      from jsonb_array_elements(p_files) e
      join storage.objects o on o.bucket_id = 'order-files' and o.name = e->>'path';

    perform public.order_document_log_event(p_document_submission_id, null, v_actor, 'submitted', null, 'pending_admin', null);
  end if;

  perform public.log_order_submission_activity(
    p_submission_id, v_actor, 'internal_details_updated', 'submitted', 'submitted', null,
    jsonb_build_object(
      'changed', '{}'::jsonb,
      'fields', 1,
      'commission_changed', false,
      'documents_changed', true,
      'confirmed', false, 'stage', 'submitted')
  );

  return jsonb_build_object('submission_id', p_submission_id,
    'document_submission_id', case when v_n > 0 then p_document_submission_id end,
    'file_count', v_n);
end;
$$;
revoke execute on function public.amend_order_submission_documents(uuid, uuid, uuid, jsonb) from public, anon;
grant  execute on function public.amend_order_submission_documents(uuid, uuid, uuid, jsonb) to authenticated;
comment on function public.amend_order_submission_documents(uuid, uuid, uuid, jsonb) is
  'Replaces the Client PO and Design Files of a PI with management: an active admin only. Retires the set on show (it stays in the history as rejected_admin) and records the new whole set as the pending initial submission, decided with the PI as before. Refused when the set changed since the screen read it. 20270511000000.';


-- ═══ 6. Proof ═══════════════════════════════════════════════════════════════

do $$
declare
  v_fn  text;
  v_def text;
begin
  if pg_get_functiondef('public.can_edit_order_submission(uuid)'::regprocedure) like '%can_amend_order_submission_under_review%' then
    raise exception 'PROOF FAILED: can_edit_order_submission must remain the owner rule';
  end if;

  foreach v_fn in array array[
    'public.set_order_submission_highlight_remark(uuid, text, integer)',
    'public.set_order_submission_sample_type(uuid, text, integer)',
    'public.set_order_submission_sales_details(uuid, uuid, text, integer, text)',
    'public.save_order_submission_internal_details(uuid, jsonb, integer, boolean, text)'
  ] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if v_def not like '%can_amend_order_submission_under_review%' then
      raise exception 'PROOF FAILED: % does not admit an admin under review', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'PROOF FAILED: anon may execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'PROOF FAILED: authenticated may not execute %', v_fn;
    end if;
  end loop;

  foreach v_fn in array array[
    'public.can_amend_order_submission_under_review(uuid)',
    'public.amend_order_submission_documents(uuid, uuid, uuid, jsonb)'
  ] loop
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'PROOF FAILED: anon may execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'PROOF FAILED: authenticated may not execute %', v_fn;
    end if;
  end loop;

  if to_regprocedure('public.set_order_submission_sales_details(uuid, uuid, text, integer)') is not null
     or to_regprocedure('public.save_order_submission_internal_details(uuid, jsonb, integer, boolean)') is not null then
    raise exception 'PROOF FAILED: an old signature survived';
  end if;
end $$;
