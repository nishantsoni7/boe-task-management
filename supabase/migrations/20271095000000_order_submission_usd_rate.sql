-- 20271095000000_order_submission_usd_rate.sql
--
-- EXPORT ORDERS IN DOLLARS (owner, 31 Dec 2026, "Build it", to the mock-up): an export PI is agreed in dollars at its
-- FOB prices, and the person who uploads it types the conversion rate.
--
--   order_submissions.usd_rate   rupees per dollar; null on a rupee PI, which is every PI that exists today.
--
-- Every amount column stays in rupees (dollars x this rate), so gates, payments, dashboards and incentives are
-- unchanged. The dollars shown are rupees / rate.
--
--   finance_payment_requests.usd_rate   the bank's rate for one payment; null = counted at the PI's rate.
--
-- ELEVEN FUNCTIONS ARE RESTATED FROM THEIR LIVE DEFINITIONS, each with only the rate added:
--   replace_order_submission_parse  (20271005000000) writes commercial.usd_rate, and records it before and after
--   order_pi_content_keys           (20270115000000) the rate is part of a PI version
--   withdraw_order_pi_revision      (20271089000000) puts the earlier version's rate back
--   order_page_bundle               (20270406000000) the Order page reads it
--   order_submission_verified_payment, order_submission_unverified_payment (20260921000000),
--   order_advance_position          (20270227000000), pi_submission_payment_summary (20270505000000),
--   pi_submissions_advance_percent  (20270327000000), order_payment_plan_read (20271090000000),
--   order_linked_payment_total      (20270221000000): a payment counts at its dollars on a dollar PI
-- Signatures and grants are unchanged. No existing row is changed.
--
-- ROLLBACK (only while no PI has a rate): re-run the eleven definitions named above, then
--   delete the 'payment_usd_rate_set' rows of finance_payment_request_activity_log and restore its check (20270905000000);
--   drop function public.set_payment_usd_rate(uuid, numeric);
--   drop trigger finance_payment_requests_usd_rate_by_function on public.finance_payment_requests;
--   drop function public.finance_payment_requests_usd_rate_by_function();
--   drop function public.payment_counted_on_pi(numeric, numeric, numeric);
--   alter table public.finance_payment_requests drop column usd_rate;
--   alter table public.order_submissions drop column usd_rate;

do $$
begin
  if to_regprocedure('public.replace_order_submission_parse(uuid, uuid, jsonb)') is null
     or to_regprocedure('public.order_page_bundle(uuid)') is null
     or to_regprocedure('public.order_pi_content_keys()') is null then
    raise exception 'DEPENDENCY MISSING: the PI functions this restates are not all here';
  end if;
  if position('note' in pg_get_functiondef('public.replace_order_submission_parse(uuid, uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'DEPENDENCY MISSING: apply 20271005000000 first';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'order_submissions' and column_name = 'usd_rate') then
    raise exception 'ALREADY APPLIED: order_submissions.usd_rate exists';
  end if;
end $$;

alter table public.order_submissions
  add column usd_rate numeric(8,4) check (usd_rate between 1 and 1000);

alter table public.finance_payment_requests
  add column usd_rate numeric(8,4) check (usd_rate between 1 and 1000);

comment on column public.finance_payment_requests.usd_rate is
  'Rupees per dollar the bank gave for this payment, on an EXPORT PI. Null: counted at the PI''s own rate.';

comment on column public.order_submissions.usd_rate is
  'Rupees per dollar of an EXPORT PI, typed at upload. Null on a rupee PI. Every amount column is rupees; dollars = rupees / usd_rate.';

create or replace function public.order_pi_content_keys()
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select array[
    'client_name', 'creation_date', 'source_created_by', 'boe_gst', 'contact_number',
    'bill_to_name', 'bill_to_phone', 'bill_to_gst', 'billing_address', 'ship_to_name', 'ship_to_phone',
    'ship_to_gst', 'shipping_address', 'order_confirmation_date', 'dispatch_commitment', 'due_date',
    'source_workbook_path', 'source_workbook_name', 'source_workbook_sha256',
    'gross_product_amount', 'discount_amount', 'subtotal_after_discount', 'fabric_cost', 'fabric_cost_meaning',
    'fabric_cost_text', 'packing_cost', 'packing_cost_meaning', 'packing_cost_text', 'transportation_amount',
    'transportation_text', 'total_before_gst', 'gst_amount', 'grand_total', 'usd_rate', 'billing_percentage',
    'fabric_responsibility', 'commercial_terms_note', 'client_city', 'payment_terms', 'billing_terms']::text[]
$$;

create or replace function public.replace_order_submission_parse(
  p_submission_id uuid,
  p_actor_id      uuid,
  p_payload       jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status      text;
  v_header      jsonb := coalesce(p_payload -> 'header', '{}'::jsonb);
  v_commercial  jsonb := coalesce(p_payload -> 'commercial', '{}'::jsonb);
  v_source      jsonb := coalesce(p_payload -> 'source', '{}'::jsonb);
  v_parse       jsonb := coalesce(p_payload -> 'parse', '{}'::jsonb);
  v_items       jsonb := coalesce(p_payload -> 'items', '[]'::jsonb);
  v_images      jsonb := coalesce(p_payload -> 'item_images', '[]'::jsonb);
  v_warnings    jsonb := coalesce(v_parse -> 'warnings', '[]'::jsonb);
  v_blocking    jsonb := coalesce(v_parse -> 'blocking_issues', '[]'::jsonb);
  v_count       integer;
  v_rep_count   integer;
  v_cust_count  integer;
  v_foreign     integer;
  v_fingerprint text := nullif(btrim(lower(coalesce(p_payload ->> 'fingerprint', ''))), '');
  v_previous    text;
  v_unchanged   boolean := false;
  -- Carried in the payload rather than as a fourth argument: `create or
  -- replace` cannot change a signature, and adding one would leave the old
  -- three-argument function in place as a token-free way in. The payload is
  -- built server-side by the same process that holds the lease.
  v_token       uuid := nullif(btrim(coalesce(p_payload ->> 'processing_token', '')), '')::uuid;
  v_held        uuid;
  -- What the workbook editor decided: whether this is an admin amendment after
  -- submission, and the reason it required.
  v_amend       jsonb;
  v_after       boolean;
  v_reason      text;
  v_order       uuid;
  v_superseded  integer := 0;
  v_cleared     boolean := false;
  -- 20270122000000: the row as it stood before this upload, and after it, so
  -- the parse_replaced entry records what the upload actually changed.
  v_was         public.order_submissions%rowtype;
  v_now         public.order_submissions%rowtype;
  -- While the PI is still being prepared, a blank workbook date leaves the
  -- date Sales entered in the app where it is (it used to erase it).
  v_preparing   boolean;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'ORDER_SUBMISSION_PAYLOAD_INVALID: a JSON object is required'
      using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'ORDER_SUBMISSION_PAYLOAD_INVALID: items must be an array'
      using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_images) <> 'array' then
    raise exception 'ORDER_SUBMISSION_PAYLOAD_INVALID: item_images must be an array'
      using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_warnings) <> 'array' or jsonb_typeof(v_blocking) <> 'array' then
    raise exception 'ORDER_SUBMISSION_PAYLOAD_INVALID: parse.warnings and parse.blocking_issues must be arrays'
      using errcode = 'P0001';
  end if;

  -- Serializes two uploads racing on the same submission, so the row the items
  -- are attached to is the row that was checked. The previous fingerprint is
  -- read under the same lock, so two concurrent replays cannot both decide they
  -- are the first.
  select s.status, s.parse_fingerprint, s.processing_token
    into v_status, v_previous, v_held
  from public.order_submissions s
  where s.id = p_submission_id
  for update;

  if not found then
    raise exception 'Order submission % not found', p_submission_id using errcode = 'P0002';
  end if;

  -- NO REPLACEMENT OUTSIDE THE LEASE.
  --
  -- The caller must present the token that currently holds this submission.
  -- That makes the whole three-step run — upload, replace, clean — the property
  -- of one processor, and it makes a late write from an abandoned attempt
  -- impossible: taking over a stale lease changes the token, so the old
  -- processor's replacement is refused rather than landing on top of the new
  -- one's work.
  if v_held is null or v_token is null or v_held <> v_token then
    raise exception
      'ORDER_SUBMISSION_PROCESSING_NOT_HELD: this parse replacement does not hold the processing lease'
      using errcode = '55P03';
  end if;

  -- Re-derives everything about p_actor_id from the database: active, holds
  -- orders.create, owns THIS submission, and the submission is still editable.
  -- THE ONLY AUTHORITY CHANGE. assert_order_submission_editor checks the STAGE
  -- before the actor, so an active admin can never replace a workbook on a PI
  -- that has left draft — the same structural bug can_edit_order_submission
  -- carried for the billing percentage. The workbook editor puts the actor
  -- first and takes a reason for an amendment.
  v_amend := public.assert_order_submission_workbook_editor(
    p_submission_id, p_actor_id,
    nullif(btrim(coalesce(p_payload ->> 'change_reason', '')), ''));

  -- A replay of the payload already stored. The write below still runs and is a
  -- no-op; what is suppressed is the audit entry, because nothing happened.
  v_unchanged := v_fingerprint is not null and v_previous is not null and v_fingerprint = v_previous;

  select * into v_was from public.order_submissions where id = p_submission_id;
  v_preparing := v_status in ('draft', 'needs_changes') and v_was.order_id is null;

  update public.order_submissions set
    parse_fingerprint       = v_fingerprint,
    client_name             = nullif(btrim(coalesce(v_header ->> 'client_name', '')), ''),
    creation_date           = nullif(v_header ->> 'creation_date', '')::date,
    source_created_by       = nullif(btrim(coalesce(v_header ->> 'source_created_by', '')), ''),
    boe_gst                 = nullif(btrim(coalesce(v_header ->> 'boe_gst', '')), ''),
    contact_number          = nullif(btrim(coalesce(v_header ->> 'contact_number', '')), ''),
    bill_to_name            = nullif(btrim(coalesce(v_header ->> 'bill_to_name', '')), ''),
    bill_to_phone           = nullif(btrim(coalesce(v_header ->> 'bill_to_phone', '')), ''),
    bill_to_gst             = nullif(btrim(coalesce(v_header ->> 'bill_to_gst', '')), ''),
    billing_address         = nullif(btrim(coalesce(v_header ->> 'billing_address', '')), ''),
    ship_to_name            = nullif(btrim(coalesce(v_header ->> 'ship_to_name', '')), ''),
    ship_to_phone           = nullif(btrim(coalesce(v_header ->> 'ship_to_phone', '')), ''),
    ship_to_gst             = nullif(btrim(coalesce(v_header ->> 'ship_to_gst', '')), ''),
    shipping_address        = nullif(btrim(coalesce(v_header ->> 'shipping_address', '')), ''),
    -- 20270122000000: a blank workbook date no longer erases the app date while
    -- the PI is being prepared. A date the workbook DOES carry still prefills
    -- the app field; the confirmation guard then asks Sales to confirm again.
    order_confirmation_date = case when v_preparing
      then coalesce(nullif(v_header ->> 'order_confirmation_date', '')::date, order_confirmation_date)
      else nullif(v_header ->> 'order_confirmation_date', '')::date end,
    workbook_order_confirmation_date = nullif(v_header ->> 'order_confirmation_date', '')::date,
    dispatch_commitment     = nullif(btrim(coalesce(v_header ->> 'dispatch_commitment', '')), ''),
    -- The dispatch DATE, when the document carried one. Decided entirely in
    -- src/lib/orders/dueDate.ts before the payload was built: this writes what
    -- it was given and never parses prose. A payload from an older build has no
    -- such key, and ->> yields NULL, which is the correct answer for it.
    due_date                = case when v_preparing
      then coalesce(nullif(v_header ->> 'due_date', '')::date, due_date)
      else nullif(v_header ->> 'due_date', '')::date end,
    workbook_due_date       = nullif(v_header ->> 'due_date', '')::date,
    source_order_number     = nullif(btrim(coalesce(v_header ->> 'source_order_number', '')), ''),

    source_workbook_path       = nullif(btrim(coalesce(v_source ->> 'workbook_path', '')), ''),
    source_workbook_name       = nullif(btrim(coalesce(v_source ->> 'workbook_name', '')), ''),
    source_workbook_size_bytes = nullif(v_source ->> 'workbook_size_bytes', '')::bigint,
    source_workbook_sha256     = nullif(btrim(lower(coalesce(v_source ->> 'workbook_sha256', ''))), ''),
    template_version           = nullif(btrim(coalesce(v_source ->> 'template_version', '')), ''),

    parse_warnings        = v_warnings,
    parse_blocking_issues = v_blocking,

    gross_product_amount    = coalesce(nullif(v_commercial ->> 'gross_product_amount', '')::numeric, 0),
    discount_amount         = coalesce(nullif(v_commercial ->> 'discount_amount', '')::numeric, 0),
    -- The row's printed wording, for display provenance only (20270122000000).
    discount_label          = left(nullif(btrim(coalesce(v_commercial ->> 'discount_label', '')), ''), 200),
    subtotal_after_discount = nullif(v_commercial ->> 'subtotal_after_discount', '')::numeric,

    -- The two cost cells: amount AND meaning AND wording, together, so the
    -- table constraint can prove they agree. A payload that omits the meaning
    -- falls back to 'numeric', which is what a plain figure is.
    fabric_cost             = nullif(v_commercial ->> 'fabric_cost', '')::numeric,
    fabric_cost_meaning     = coalesce(nullif(btrim(coalesce(v_commercial ->> 'fabric_cost_meaning', '')), ''), 'numeric'),
    fabric_cost_text        = nullif(btrim(coalesce(v_commercial ->> 'fabric_cost_text', '')), ''),
    packing_cost            = nullif(v_commercial ->> 'packing_cost', '')::numeric,
    packing_cost_meaning    = coalesce(nullif(btrim(coalesce(v_commercial ->> 'packing_cost_meaning', '')), ''), 'numeric'),
    packing_cost_text       = nullif(btrim(coalesce(v_commercial ->> 'packing_cost_text', '')), ''),

    transportation_amount   = nullif(v_commercial ->> 'transportation_amount', '')::numeric,
    transportation_text     = nullif(btrim(coalesce(v_commercial ->> 'transportation_text', '')), ''),
    total_before_gst        = nullif(v_commercial ->> 'total_before_gst', '')::numeric,
    gst_amount              = nullif(v_commercial ->> 'gst_amount', '')::numeric,
    grand_total             = nullif(v_commercial ->> 'grand_total', '')::numeric,
    -- 20271095000000: an export PI's rate; absent on a rupee PI, which clears it.
    usd_rate                = nullif(v_commercial ->> 'usd_rate', '')::numeric
  where id = p_submission_id;

  -- Atomic replacement. Deleting the items cascades their image rows away, so
  -- an obsolete picture from a previous upload cannot survive into the new
  -- reading of the document.
  delete from public.order_submission_items where submission_id = p_submission_id;

  insert into public.order_submission_items (
    id, submission_id, source_row, item_sequence, source_product_code, product_name,
    quantity, dimensions, material, customization, cost_per_piece, total_amount,
    image_storage_path, image_mime_type, image_sha256, image_anchor_row, sort_order
  )
  select
    -- The CLIENT may supply the item id, and now always does: the image keys
    -- contain it and the objects are uploaded BEFORE this function runs.
    coalesce(nullif(item ->> 'id', '')::uuid, gen_random_uuid()),
    p_submission_id,
    (item ->> 'source_row')::integer,
    nullif(btrim(coalesce(item ->> 'item_sequence', '')), ''),
    nullif(btrim(coalesce(item ->> 'source_product_code', '')), ''),
    nullif(btrim(coalesce(item ->> 'product_name', '')), ''),
    (item ->> 'quantity')::numeric,
    nullif(btrim(coalesce(item ->> 'dimensions', '')), ''),
    -- Separate columns, deliberately. Never merged.
    nullif(btrim(coalesce(item ->> 'material', '')), ''),
    nullif(btrim(coalesce(item ->> 'customization', '')), ''),
    (item ->> 'cost_per_piece')::numeric,
    (item ->> 'total_amount')::numeric,
    -- Legacy compatibility fields, written from the representative image.
    nullif(btrim(coalesce(item ->> 'image_storage_path', '')), ''),
    nullif(btrim(coalesce(item ->> 'image_mime_type', '')), ''),
    nullif(btrim(lower(coalesce(item ->> 'image_sha256', ''))), ''),
    nullif(item ->> 'image_anchor_row', '')::integer,
    coalesce(nullif(item ->> 'sort_order', '')::integer, (ordinality - 1)::integer)
  from jsonb_array_elements(v_items) with ordinality as t(item, ordinality);

  -- Every image must name an item of THIS submission. The composite foreign key
  -- below would refuse a foreign one anyway; this check exists so the failure
  -- is a named business error rather than a constraint violation, and so the
  -- count of them can be reported.
  select count(*) into v_foreign
  from jsonb_array_elements(v_images) as img
  where not exists (
    select 1 from public.order_submission_items i
    where i.id = nullif(img.value ->> 'item_id', '')::uuid
      and i.submission_id = p_submission_id
  );

  if v_foreign > 0 then
    raise exception
      'ORDER_SUBMISSION_IMAGE_ITEM_UNKNOWN: % image(s) name a product line that does not belong to this submission',
      v_foreign
      using errcode = 'P0001';
  end if;

  insert into public.order_submission_item_images (
    submission_id, item_id, role, position,
    storage_path, mime_type, sha256, source_media_path, anchor_row, note
  )
  select
    p_submission_id,
    (img ->> 'item_id')::uuid,
    img ->> 'role',
    (img ->> 'position')::integer,
    btrim(img ->> 'storage_path'),
    btrim(img ->> 'mime_type'),
    lower(btrim(img ->> 'sha256')),
    nullif(btrim(coalesce(img ->> 'source_media_path', '')), ''),
    (img ->> 'anchor_row')::integer,
    nullif(btrim(coalesce(img ->> 'note', '')), '')
  from jsonb_array_elements(v_images) as t(img);

  select count(*) into v_count
  from public.order_submission_items where submission_id = p_submission_id;

  select
    count(*) filter (where role = 'representative'),
    count(*) filter (where role = 'customization')
  into v_rep_count, v_cust_count
  from public.order_submission_item_images where submission_id = p_submission_id;

  -- NO ENTRY FOR A REPLAY. Pressing Retry after a network timeout is not three
  -- submissions, and an append-only trail that said so would be a false record
  -- of what an employee did. A genuine re-parse — a corrected workbook, a
  -- different file — has a different fingerprint and is logged normally.
  if not v_unchanged then
    select * into v_now from public.order_submissions where id = p_submission_id;
    perform public.log_order_submission_activity(
      p_submission_id, p_actor_id, 'parse_replaced', v_status, v_status, null,
      jsonb_build_object(
        'item_count',                 v_count,
        'representative_image_count', v_rep_count,
        'customization_image_count',  v_cust_count,
        'warning_count',              jsonb_array_length(v_warnings),
        'blocking_issue_count',       jsonb_array_length(v_blocking),
        -- 20270122000000: WHAT THE UPLOAD CHANGED, not only how big it was.
        -- The same keys before and after, so a reader can diff them directly.
        'before', jsonb_build_object(
          'grand_total',             v_was.grand_total,
          'usd_rate',                v_was.usd_rate,
          'total_before_gst',        v_was.total_before_gst,
          'gst_amount',              v_was.gst_amount,
          'discount_amount',         v_was.discount_amount,
          'discount_label',          v_was.discount_label,
          'order_confirmation_date', v_was.order_confirmation_date,
          'due_date',                v_was.due_date,
          'workbook_sha256',         v_was.source_workbook_sha256),
        'after', jsonb_build_object(
          'grand_total',             v_now.grand_total,
          'usd_rate',                v_now.usd_rate,
          'total_before_gst',        v_now.total_before_gst,
          'gst_amount',              v_now.gst_amount,
          'discount_amount',         v_now.discount_amount,
          'discount_label',          v_now.discount_label,
          'order_confirmation_date', v_now.order_confirmation_date,
          'due_date',                v_now.due_date,
          'workbook_sha256',         v_now.source_workbook_sha256),
        'workbook_dates', jsonb_build_object(
          'order_confirmation_date', v_now.workbook_order_confirmation_date,
          'due_date',                v_now.workbook_due_date),
        'internal_details_confirmation_cleared',
          v_was.internal_details_confirmed_at is not null and v_now.internal_details_confirmed_at is null
      )
    );
  end if;

  -- ═══ WHAT A REPLACEMENT MEANS ONCE THE PI HAS LEFT DRAFT ═══════════════
  --
  -- Everything below is skipped entirely for the ordinary case — an owner
  -- re-uploading their own draft — because none of it applies there. It runs
  -- only when the PI has been submitted or already has an Order.
  v_after  := coalesce((v_amend ->> 'after_submission')::boolean, false);
  v_reason := v_amend ->> 'reason';

  if v_after and not v_unchanged then
    select order_id into v_order from public.order_submissions where id = p_submission_id;

    -- ── Finance verification cannot survive a new commercial basis ──
    --
    -- The clearing trigger from 20260915000000 fires on a STATUS CHANGE, and a
    -- workbook replacement is not one: a submitted PI stays submitted. So a
    -- sign-off made against the previous figures would otherwise stand against
    -- the new ones. Cleared here, for the same reason the trigger clears it
    -- anywhere else — whatever finance signed off is no longer the thing under
    -- review.
    --
    -- The reduced-payment exception needs no equivalent, and deliberately so:
    -- order_submission_exception_current() DERIVES currency by comparing the
    -- recorded basis against the live grand total, workbook hash and both
    -- terms. Replacing the workbook moves every one of them, so the decision
    -- stops being current on its own. Storing a second answer would be a second
    -- thing to keep in step.
    update public.order_submissions
       set finance_verified_by            = null,
           finance_verified_at            = null,
           finance_verified_submission_at = null
     where id = p_submission_id
       and finance_verified_at is not null;
    v_cleared := found;

    if v_order is not null then
      -- ── The Order carries the corrected figures ──
      --
      -- Its IDENTITY does not move: not the id, not the confirmed number, not
      -- the PI linkage, not one payment and not one allocation. Only the
      -- mirrored values follow their source.
      perform set_config('boe.amendment_context', 'order_amendment', true);

      update public.orders o
         set client_name         = coalesce(s.client_name, o.client_name),
             confirm_date        = coalesce(s.order_confirmation_date, o.confirm_date),
             due_date            = s.due_date,
             total_value         = s.grand_total,
             total_product_value = s.gross_product_amount,
             billing_percentage  = s.billing_percentage,
             updated_at          = now()
        from public.order_submissions s
       where o.id = v_order and s.id = p_submission_id;

      perform set_config('boe.amendment_context', '', true);


      -- Every figure on both documents came from the file that was just
      -- replaced, so the ready pair is stale in full.
      v_superseded := public.supersede_order_documents(v_order, 'pi_data_amended');

      insert into public.order_activity_log (order_id, actor_id, event_type, payload)
      values (v_order, p_actor_id, 'order_workbook_replaced',
              jsonb_build_object('submission_id', p_submission_id,
                                 'reason', v_reason,
                                 'after_approval', true,
                                 'superseded_documents', v_superseded));
    end if;

    perform public.log_order_submission_activity(
      p_submission_id, p_actor_id, 'workbook_replaced_by_admin',
      v_status, v_status, v_reason,
      jsonb_build_object('after_submission', true,
                         'finance_verification_cleared', v_cleared,
                         'order_id', v_order,
                         'superseded_documents', v_superseded,
                         'item_count', v_count)
    );
  end if;

  return jsonb_build_object(
    'id', p_submission_id,
    'status', v_status,
    'after_submission', coalesce(v_after, false),
    'finance_verification_cleared', v_cleared,
    'superseded_documents', v_superseded,
    'item_count', v_count,
    'representative_image_count', v_rep_count,
    'customization_image_count', v_cust_count,
    'blocking_issue_count', jsonb_array_length(v_blocking),
    'unchanged', v_unchanged
  );
end;
$$;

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
  v_wait     public.order_pi_versions%rowtype;   -- a later revision that waits, if any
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
  -- (20271089000000) A later in-app edit that waits was made on this version, so
  -- it carries its changes: this one closes as merged into it. Anything else
  -- open (a workbook, or a version going back to Sales) is still decided first.
  select * into v_wait from public.order_pi_versions v
   where v.order_id = v_order.id and v.status in ('pending', 'admin_approved') for update;
  if v_wait.id is not null
     and (v_to_sales or v_wait.status <> 'pending'
          or v_wait.source_kind <> 'edit' or v_ver.source_kind <> 'edit'
          or v_wait.version_number < v_ver.version_number
          or v_wait.uploaded_at < coalesce(v_ver.applied_at, v_ver.decided_at)) then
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
    total_before_gst = r.total_before_gst, gst_amount = r.gst_amount, grand_total = r.grand_total, usd_rate = r.usd_rate,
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
  elsif v_wait.id is not null then
    update public.order_pi_versions
       set status = 'rejected', decided_by = v_actor, decided_at = v_now,
           decision_reason = format('Merged into PI V%s', v_wait.version_number), applied_at = null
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
                             'merged_into_version_number', v_wait.version_number,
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
    'status',                  case when v_to_sales or v_wait.id is not null then 'rejected' else 'pending' end,
    'merged_into_version_number', v_wait.version_number,
    'restored_version_id',     v_prev.id,
    'restored_version_number', v_prev.version_number,
    'order_amendment',         v_amend -> 'changes',
    'codes_withdrawn',         v_codes);
end;
$$;

create or replace function public.order_page_bundle(p_order_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_order      jsonb;
  v_sub_id     uuid;
  v_sub        jsonb;
  v_items      jsonb;
  v_images     jsonb;
  v_codes      jsonb;
  v_versions   jsonb;
  v_trail      jsonb;
  v_handoffs   jsonb;
  v_comm       jsonb;
  v_comm_ok    jsonb;
  v_pay        jsonb;
  v_alloc      jsonb;
  v_totals     jsonb;
  v_activity   jsonb;
  v_appr       jsonb;
  v_chg        jsonb;
  v_people     jsonb;
  v_adv        jsonb;
  v_tbg        jsonb;
  v_pay_ids    uuid[];
  v_people_ids uuid[];
begin
  -- THE ORDER ITSELF decides whether there is anything to return: RLS shows the reader this row or it does not.
  select jsonb_build_object(
           'id', o.id, 'display_number', o.display_number, 'client_name', o.client_name,
           'requested_by', o.requested_by, 'assigned_to', o.assigned_to, 'created_by', o.created_by,
           'confirm_date', o.confirm_date, 'due_date', o.due_date,
           'total_value', o.total_value, 'total_product_value', o.total_product_value,
           'lead_source', o.lead_source, 'status', o.status, 'notes', o.notes,
           'created_at', o.created_at, 'updated_at', o.updated_at,
           'source_order_request_id', o.source_order_request_id, 'source_request_number', o.source_request_number,
           'is_test_data', o.is_test_data, 'source_order_submission_id', o.source_order_submission_id,
           'billing_percentage', o.billing_percentage, 'sample_type', o.sample_type, 'sample_type_set_at', o.sample_type_set_at,
           'production_alignment', o.production_alignment, 'production_aligned_by', o.production_aligned_by,
           'production_aligned_at', o.production_aligned_at, 'production_alignment_note', o.production_alignment_note,
           'requested_by_user', (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = o.requested_by),
           'assigned_to_user', (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = o.assigned_to),
           'created_by_user', (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = o.created_by),
           'production_aligned_by_user', (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = o.production_aligned_by)
         ),
         o.source_order_submission_id
    into v_order, v_sub_id
    from public.orders o
   where o.id = p_order_id;

  if v_order is null then
    return jsonb_build_object('found', false);
  end if;

  -- The advance base is a computed column that may not exist on an older database: read alone, fail alone.
  begin
    select to_jsonb(public.order_total_before_gst(o)) into v_tbg from public.orders o where o.id = p_order_id;
  exception when others then
    v_tbg := null;
  end;
  v_order := v_order || jsonb_build_object('total_before_gst', v_tbg);

  begin
    v_adv := jsonb_build_object('ok', true, 'data', to_jsonb(public.order_advance_readiness(p_order_id)));
  exception when others then
    v_adv := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  -- ── The source PI. An order with no source submission has none of these. ──
  if v_sub_id is not null then
    begin
      select jsonb_build_object('ok', true, 'data', to_jsonb(t)) into v_sub
        from (select id, client_name, bill_to_name, ship_to_name, creation_date, source_created_by, contact_number,
                     bill_to_phone, ship_to_phone, billing_address, shipping_address, client_city, bill_to_gst, ship_to_gst,
                     order_confirmation_date, dispatch_commitment, due_date, gross_product_amount, discount_amount,
                     subtotal_after_discount, fabric_cost, fabric_cost_meaning, fabric_cost_text, packing_cost,
                     packing_cost_meaning, packing_cost_text, transportation_amount, transportation_text, total_before_gst,
                     gst_amount, grand_total, usd_rate, commercial_terms_note, fabric_responsibility, billing_percentage, billing_terms,
                     payment_terms, sample_type, advance_exception_reason_code, source_workbook_name, source_workbook_path
                from public.order_submissions where id = v_sub_id) t;
      if v_sub is null then v_sub := jsonb_build_object('ok', true, 'data', null); end if;
    exception when others then
      v_sub := jsonb_build_object('ok', false, 'code', sqlstate);
    end;

    begin
      select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order asc), '[]'::jsonb)) into v_items
        from (select id, source_row, item_sequence, source_product_code, product_name, quantity, dimensions, material,
                     customization, cost_per_piece, total_amount, sort_order
                from public.order_submission_items where submission_id = v_sub_id) t;
    exception when others then
      v_items := jsonb_build_object('ok', false, 'code', sqlstate);
    end;

    begin
      select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.position asc), '[]'::jsonb)) into v_images
        from (select item_id, role, position, storage_path
                from public.order_submission_item_images where submission_id = v_sub_id) t;
    exception when others then
      v_images := jsonb_build_object('ok', false, 'code', sqlstate);
    end;

    begin
      select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)) into v_trail
        from (select id, action, actor_id, note, created_at, metadata
                from public.order_submission_activity where submission_id = v_sub_id) t;
    exception when others then
      v_trail := jsonb_build_object('ok', false, 'code', sqlstate);
    end;

    begin
      select jsonb_build_object('ok', true, 'data', to_jsonb(t)) into v_comm
        from (select middleman_commission, middleman_recipient, middleman_commission_basis, middleman_commission_amount,
                     middleman_commission_percent, middleman_commission_percent_of
                from public.order_submission_middleman_commissions where submission_id = v_sub_id) t;
      if v_comm is null then v_comm := jsonb_build_object('ok', true, 'data', null); end if;
    exception when others then
      v_comm := jsonb_build_object('ok', false, 'code', sqlstate);
    end;

    begin
      v_comm_ok := jsonb_build_object('ok', true, 'data', to_jsonb(public.can_read_order_submission_commission(v_sub_id)));
    exception when others then
      v_comm_ok := jsonb_build_object('ok', false, 'code', sqlstate);
    end;
  else
    v_sub := jsonb_build_object('ok', true, 'data', null);
    v_items := jsonb_build_object('ok', true, 'data', '[]'::jsonb);
    v_images := jsonb_build_object('ok', true, 'data', '[]'::jsonb);
    v_trail := jsonb_build_object('ok', true, 'data', '[]'::jsonb);
    v_comm := jsonb_build_object('ok', true, 'data', null);
    v_comm_ok := jsonb_build_object('ok', true, 'data', false);
  end if;

  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)) into v_codes
      from (select submission_item_id, boe_sequence, source_product_code, source_item_sequence
              from public.order_product_codes where order_id = p_order_id) t;
  exception when others then
    v_codes := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.version_number desc), '[]'::jsonb)) into v_versions
      from (select id, order_id, submission_id, version_number, status, workbook_path, workbook_name, uploaded_by, uploaded_at,
                   revision_reason, decided_by, decided_at, decision_reason, superseded_at, operations_reviewer,
                   operations_decided_by, operations_decided_at, operations_reason, source_kind
              from public.order_pi_versions where order_id = p_order_id) t;
  exception when others then
    v_versions := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.version_number desc), '[]'::jsonb)) into v_handoffs
      from (select id, order_id, pi_version_id, submission_id, version_number, approved_by, approved_at, assigned_to, assigned_at,
                   unassigned_reason, production_alignment_at_approval, prior_handoff_status, status, accepted_by, accepted_at,
                   accepted_note, acceptance_withdrawn_by, acceptance_withdrawn_at, acceptance_withdrawn_reason, clarification_by,
                   clarification_at, clarification_reason, superseded_at, superseded_by_version_id, created_at
              from public.order_operations_handoffs where order_id = p_order_id) t;
  exception when others then
    v_handoffs := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  -- ── Money ──
  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.payment_date desc), '[]'::jsonb)) into v_pay
      from (select id, client_name, amount, payment_date, payment_mode, order_number, status, usd_rate
              from public.finance_payment_requests where order_id = p_order_id) t;
  exception when others then
    v_pay := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)) into v_alloc
      from (select a.id, a.allocated_amount, a.status,
                   (select jsonb_build_object('id', p.id, 'client_name', p.client_name, 'amount', p.amount,
                                              'payment_date', p.payment_date, 'payment_mode', p.payment_mode,
                                              'order_number', p.order_number, 'status', p.status, 'usd_rate', p.usd_rate)
                      from public.finance_payment_requests p where p.id = a.payment_request_id) as payment
              from public.finance_payment_allocations a
             where a.order_id = p_order_id and a.status = 'active') t;
  exception when others then
    v_alloc := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  -- The whole-payment fact (payment_active_allocation_totals), for every payment this page can show: the
  -- order's own linked payments and the payments its allocations came from.
  begin
    v_pay_ids := array(
      select x from (
        select p.id as x from public.finance_payment_requests p where p.order_id = p_order_id
        union
        select a.payment_request_id from public.finance_payment_allocations a
          join public.finance_payment_requests p on p.id = a.payment_request_id
         where a.order_id = p_order_id and a.status = 'active'
      ) s where x is not null);
    if coalesce(array_length(v_pay_ids, 1), 0) = 0 then
      v_totals := jsonb_build_object('ok', true, 'data', '[]'::jsonb);
    else
      select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(jsonb_build_object(
                'payment_request_id', t.payment_request_id, 'active_total', t.active_total)), '[]'::jsonb)) into v_totals
        from public.payment_active_allocation_totals(v_pay_ids) t;
    end if;
  exception when others then
    v_totals := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  -- ── The order's own trail ──
  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)) into v_activity
      from (select l.id, l.event_type, l.payload, l.created_at,
                   (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = l.actor_id) as actor
              from public.order_activity_log l where l.order_id = p_order_id) t;
  exception when others then
    v_activity := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)) into v_appr
      from (select e.id, e.order_id, e.approval_kind, e.status, e.evidence_path, e.actor_id, e.created_at,
                   (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = e.actor_id) as actor
              from public.order_approval_events e where e.order_id = p_order_id) t;
  exception when others then
    v_appr := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  begin
    select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)) into v_chg
      from (select c.id, c.order_id, c.order_number_snapshot, c.request_type, c.requested_by, c.reason,
                   c.proposed_client_name, c.proposed_total_value, c.proposed_total_product_value,
                   c.proposed_confirm_date, c.proposed_due_date, c.proposed_lead_source, c.proposed_notes,
                   c.baseline_client_name, c.baseline_total_value, c.baseline_total_product_value,
                   c.baseline_confirm_date, c.baseline_due_date, c.baseline_lead_source, c.baseline_notes,
                   c.status, c.reviewed_by, c.reviewed_at, c.review_note, c.created_at,
                   (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = c.requested_by) as requester
              from public.order_change_requests c where c.order_id = p_order_id) t;
  exception when others then
    v_chg := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  -- ── Names: everybody the PI versions, the PI trail and the handoffs mention (what the page's "names" read asks) ──
  begin
    v_people_ids := array(
      select distinct x from (
        select unnest(array[v.uploaded_by, v.decided_by, v.operations_reviewer, v.operations_decided_by]) as x
          from public.order_pi_versions v where v.order_id = p_order_id
        union all
        select a.actor_id from public.order_submission_activity a where v_sub_id is not null and a.submission_id = v_sub_id
        union all
        select unnest(array[h.approved_by, h.assigned_to, h.accepted_by, h.clarification_by])
          from public.order_operations_handoffs h where h.order_id = p_order_id
      ) s where x is not null);
    if coalesce(array_length(v_people_ids, 1), 0) = 0 then
      v_people := jsonb_build_object('ok', true, 'data', '[]'::jsonb);
    else
      select jsonb_build_object('ok', true, 'data', coalesce(jsonb_agg(jsonb_build_object(
               'id', u.id, 'full_name', u.full_name, 'is_active', u.is_active)), '[]'::jsonb)) into v_people
        from public.users u where u.id = any (v_people_ids);
    end if;
  exception when others then
    v_people := jsonb_build_object('ok', false, 'code', sqlstate);
  end;

  return jsonb_build_object(
    'found', true,
    'order', v_order,
    'advance', v_adv,
    'submission', v_sub,
    'items', v_items,
    'images', v_images,
    'codes', v_codes,
    'versions', v_versions,
    'trail', v_trail,
    'handoffs', v_handoffs,
    'commission', v_comm,
    'commission_readable', v_comm_ok,
    'payments', v_pay,
    'allocations', v_alloc,
    'active_totals', v_totals,
    'activity', v_activity,
    'approvals', v_appr,
    'change_requests', v_chg,
    'people', v_people
  );
end;
$$;

-- ═══ Self-checks: executed, so a failed apply aborts rather than half-applies ═══
-- ════════════════════════════════════════════════════════════════════════════
-- PAYMENTS ON AN EXPORT PI
-- ════════════════════════════════════════════════════════════════════════════
-- The bank pays rupees at its own rate that day. The payment keeps the rupees received; its rate says how many
-- dollars that was. On a dollar PI those dollars are what count, so a move in the rate cannot make a paid client
-- look short. Six sums of a PI's or an Order's payments are restated with that one change.

create or replace function public.payment_counted_on_pi(p_rupees numeric, p_payment_rate numeric, p_pi_rate numeric)
returns numeric
language sql
immutable
parallel safe
set search_path = public, pg_temp
as $$
  -- No rate on the PI (a rupee PI) or on the payment: the rupees received, as before.
  -- Rounded UP to the paisa, so the paisa lost storing a PI's rupee total never leaves it one paisa unpaid.
  select case when p_payment_rate is null or p_pi_rate is null or p_payment_rate = p_pi_rate then p_rupees
              else round(ceil(round(p_rupees / p_payment_rate, 2) * p_pi_rate * 100) / 100, 2) end
$$;
revoke all on function public.payment_counted_on_pi(numeric, numeric, numeric) from public, anon;
grant execute on function public.payment_counted_on_pi(numeric, numeric, numeric) to authenticated, service_role;

create or replace function public.order_submission_verified_payment(p_submission_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, s.usd_rate)), 0)::numeric
  from public.finance_payment_allocations a
  join public.finance_payment_requests f on f.id = a.payment_request_id
  join public.order_submissions s on s.id = a.order_submission_id
  where a.order_submission_id = p_submission_id
    and a.status = 'active'
    and public.finance_payment_status_is_verified(f.status)
$$;

create or replace function public.order_submission_unverified_payment(p_submission_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, s.usd_rate)), 0)::numeric
  from public.finance_payment_allocations a
  join public.finance_payment_requests f on f.id = a.payment_request_id
  join public.order_submissions s on s.id = a.order_submission_id
  where a.order_submission_id = p_submission_id
    and a.status = 'active'
    and f.status in ('pending_approval', 'needs_clarification')
$$;

create or replace function public.order_advance_position(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  o          public.orders%rowtype;
  s          public.order_submissions%rowtype;
  v_known    boolean;
  v_base     numeric;
  v_value_known boolean;
  v_verified numeric;
  v_awaiting numeric;
  v_usd_rate numeric;
  v_required numeric;
  v_short    numeric;
  v_version  uuid;
  v_exc      public.order_advance_exceptions%rowtype;
  v_pi_exc   boolean := false;
  v_hold     public.order_advance_holds%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then return null; end if;
  select x.usd_rate into v_usd_rate from public.order_submissions x where x.id = o.source_order_submission_id;

  -- 20270227000000: THE ADVANCE IS MEASURED AGAINST THE TOTAL BEFORE GST, not the
  -- Grand Total. The base is derived on read (order_advance_base): the in-force PI
  -- version's pre-GST total, or the source PI's, when its Grand Total is the Order's
  -- value; otherwise there is no base. NULL, zero and NaN are "no base on record":
  -- nothing to measure against, never 0%, never ready on the percentage.
  v_base  := public.order_advance_base(o.id);
  v_known := v_base is not null and v_base <> 'NaN'::numeric and v_base > 0;
  v_value_known := o.total_value is not null and o.total_value <> 'NaN'::numeric and o.total_value > 0;

  select coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, v_usd_rate)), 0) into v_verified
    from public.finance_payment_allocations a join public.finance_payment_requests f on f.id = a.payment_request_id
   where a.order_id = o.id and a.status = 'active' and public.finance_payment_status_is_verified(f.status);
  select coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, v_usd_rate)), 0) into v_awaiting
    from public.finance_payment_allocations a join public.finance_payment_requests f on f.id = a.payment_request_id
   where a.order_id = o.id and a.status = 'active' and f.status in ('pending_approval', 'needs_clarification');

  if v_known then
    v_required := public.order_submission_required_payment(v_base);
    v_short    := greatest(coalesce(public.order_submission_payment_shortfall(v_base, v_verified), v_required - v_verified), 0);
  end if;

  select v.id into v_version from public.order_pi_versions v
   where v.order_id = o.id and v.status = 'approved' limit 1;

  -- An administrator's exception for THIS value basis, still backed by the
  -- money it was given against.
  select * into v_exc from public.order_advance_exceptions e
   where e.order_id = o.id
     and e.value_epoch = o.value_epoch
     and e.order_value is not distinct from o.total_value
     and e.pi_version_id is not distinct from v_version
     and v_verified >= e.verified_at_grant
     and not exists (select 1 from public.order_advance_exception_voids x where x.exception_id = e.id)
   order by e.approved_at desc limit 1;

  -- The PI's own pre-conversion exception: only while the Order has never
  -- been re-valued, the PI still carries the figures it was decided on, the
  -- verified money has not fallen below what it was when the administrator
  -- DECIDED it (advance_exception_decided_verified; older decisions fall back
  -- to the recorded percentage), and no reversal has voided it.
  if o.source_order_submission_id is not null and o.value_epoch = 0 then
    select * into s from public.order_submissions where id = o.source_order_submission_id;
    v_pi_exc := coalesce(s.id is not null
      and s.grand_total is not distinct from o.total_value
      and v_verified >= public.order_pi_exception_floor(s.advance_exception_decided_verified, s.advance_exception_percent, o.total_value)
      and not exists (select 1 from public.order_advance_exception_voids x where x.order_id = o.id and x.exception_id is null)
      and public.order_submission_exception_current(
            s.advance_exception_status,
            s.advance_exception_decided_grand_total,     s.grand_total,
            s.advance_exception_decided_workbook_sha256, s.source_workbook_sha256,
            s.advance_exception_decided_payment_terms,   s.payment_terms,
            s.advance_exception_decided_billing_terms,   s.billing_terms), false);
  end if;

  select * into v_hold from public.order_advance_holds h where h.order_id = o.id and h.resolved_at is null;

  return jsonb_build_object(
    'order_value',  o.total_value,
    'value_known',  v_known,            -- since 20270227000000: the advance BASE is known
    'order_value_known', v_value_known,
    'advance_base', v_base,
    'usd_rate',     v_usd_rate,
    'value_epoch',  o.value_epoch,
    'pi_version_id', v_version,
    'verified',     v_verified,
    'awaiting',     v_awaiting,
    'required',     v_required,
    'shortfall',    v_short,
    -- truncated, as the dashboard and the PI summary do: 39.9999% must never read 40.00% beside a shortfall
    'percent',      case when v_known then trunc(100 * v_verified / v_base, 2) end,
    'threshold_percent', public.order_submission_standard_advance_percent(),
    'below',        not v_known or v_short > 0,
    'exception',    case when v_exc.id is not null then jsonb_build_object(
                      'source', 'order', 'approved_by', v_exc.approved_by, 'approved_at', v_exc.approved_at,
                      'reason', v_exc.reason, 'order_value', v_exc.order_value)
                    when v_pi_exc then jsonb_build_object('source', 'pi', 'approved_by', s.advance_exception_decided_by,
                      'approved_at', s.advance_exception_decided_at)
                    end,
    'hold',         case when v_hold.id is not null then jsonb_build_object(
                      'id', v_hold.id, 'cause', v_hold.cause, 'held_at', v_hold.held_at,
                      'order_value', v_hold.order_value, 'previous_order_value', v_hold.previous_order_value,
                      'verified', v_hold.verified, 'percent', v_hold.percent, 'shortfall', v_hold.shortfall)
                    end,
    -- 20270205000000: production needs the verified 40% or an Order-level
    -- (administrator's, with a reason) exception. The PI's own exception lets
    -- the PI become an Order; it no longer starts production by itself.
    'ready',        (v_known and v_short = 0) or v_exc.id is not null);
end;
$$;

CREATE OR REPLACE FUNCTION public.pi_submission_payment_summary(p_submission_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
set search_path = public, pg_temp
AS $function$
declare
  v_actor     uuid := auth.uid();
  v_sub       public.order_submissions%rowtype;
  v_verified  numeric := 0;
  v_unverif   numeric := 0;
  v_attached  numeric := 0;
  v_rupees    numeric := 0;
  v_total     numeric;
  v_base      numeric;
  v_base_ok   boolean;
  v_required  numeric;
  v_meets      boolean;
  v_attached_meets boolean;
  v_exc_current boolean;
  v_position  text;
  v_sub_position text;
  v_pi_approved boolean;
  v_pi_approver text;
  v_is_admin  boolean;
  v_fin_all   boolean;
  v_rows      jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_sub from public.order_submissions where id = p_submission_id;

  if not found or not public.can_view_order_submission(p_submission_id) then
    raise exception 'ORDER_SUBMISSION_NOT_AVAILABLE: that PI is not available.'
      using errcode = '42501';
  end if;

  v_is_admin := exists (
    select 1 from public.users u
    where u.id = v_actor and u.role = 'admin' and u.is_active
      and coalesce(u.is_deleted, false) = false
  );
  v_fin_all := public.actor_has_module_permission('finance', 'view_all');

  select
    coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, v_sub.usd_rate)) filter (
      where public.finance_payment_status_is_verified(f.status)), 0),
    coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, v_sub.usd_rate)) filter (
      where f.status in ('pending_approval', 'needs_clarification')), 0)
    ,
    coalesce(sum(a.allocated_amount) filter (
      where public.finance_payment_status_is_verified(f.status)
         or f.status in ('pending_approval', 'needs_clarification')), 0)
    into v_verified, v_unverif, v_rupees
  from public.finance_payment_allocations a
  join public.finance_payment_requests f on f.id = a.payment_request_id
  where a.order_submission_id = p_submission_id
    and a.status = 'active';

  v_attached := v_verified + v_unverif;
  v_total    := v_sub.grand_total;
  -- 20270227000000: every advance figure below is measured against the TOTAL
  -- BEFORE GST (advance_base). No usable base: percentages, required and
  -- shortfall are NULL and the gate is not cleared.
  v_base_ok  := v_sub.total_before_gst is not null and v_sub.total_before_gst <> 'NaN'::numeric and v_sub.total_before_gst > 0
                and v_sub.total_before_gst <= coalesce(v_sub.grand_total, v_sub.total_before_gst);
  v_base     := case when v_base_ok then v_sub.total_before_gst end;
  v_required := public.order_submission_required_payment(v_base);
  v_meets    := v_required is not null and v_verified >= v_required;
  v_attached_meets := v_required is not null and v_attached >= v_required;

  v_exc_current := public.order_submission_exception_current(
    v_sub.advance_exception_status,
    v_sub.advance_exception_decided_grand_total,     v_sub.grand_total,
    v_sub.advance_exception_decided_workbook_sha256, v_sub.source_workbook_sha256,
    v_sub.advance_exception_decided_payment_terms,   v_sub.payment_terms,
    v_sub.advance_exception_decided_billing_terms,   v_sub.billing_terms);

  v_position := case
    when not v_base_ok                               then 'payment_required'
    when v_meets                                     then 'standard_met'
    when v_exc_current                               then 'exception_approved'
    when v_sub.advance_exception_status = 'approved' then 'exception_stale'
    when v_sub.advance_exception_status = 'pending'  then 'exception_pending'
    when v_sub.advance_exception_status = 'rejected' then 'exception_rejected'
    when v_unverif > 0                               then 'verification_pending'
    else 'payment_required'
  end;

  -- WHERE THE SUBMISSION RULE STANDS, resolved here so the dialog that asks
  -- for a reason and the door that refuses without one read one answer.
  v_sub_position := case
    when v_attached_meets then 'attached_met'
    when v_attached > 0   then 'attached_partial'
    else 'no_payment'
  end;

  -- THE PI DECISION. On an approved record it is read straight, as the finance
  -- check is: the columns are deliberately kept, and submitted_at no longer
  -- moves.
  v_pi_approved := case
    when v_sub.status = 'approved' then v_sub.pi_approved_at is not null
    else public.order_submission_pi_approved(
           v_sub.pi_approved_at, v_sub.pi_approved_submission_at, v_sub.submitted_at)
  end;

  select u.full_name into v_pi_approver
  from public.users u where u.id = v_sub.pi_approved_by;

  select coalesce(jsonb_agg(r order by r->>'created_at' desc), '[]'::jsonb)
    into v_rows
  from (
    select jsonb_build_object(
      'allocation_id',     a.id,
      'allocation_status', a.status,
      'allocated_amount',  a.allocated_amount,
      'usd_rate',          f.usd_rate,
      'counted_amount',    public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, v_sub.usd_rate),
      'payment_id',        f.id,
      'request_number',    f.request_number,
      'human_payment_id',  f.human_payment_id,
      'amount',            f.amount,
      'payment_date',      f.payment_date,
      'payment_mode',      f.payment_mode,
      'reference',         f.proof_note,
      'remarks',           f.sales_note,
      'status',            f.status,
      'is_verified',       public.finance_payment_status_is_verified(f.status),
      'admin_note',        f.admin_note,
      'entered_by',        eb.full_name,
      'verified_by',       vb.full_name,
      'created_at',        f.created_at,
      'verified_at',       f.approved_at,
      'rejected_at',       f.rejected_at,
      'proof_count',       (select count(*) from public.payment_proof_attachments pa
                             where pa.payment_request_id = f.id),
      'can_view_proof',    (v_is_admin or f.submitted_by = v_actor)
    ) as r
    from public.finance_payment_allocations a
    join public.finance_payment_requests f on f.id = a.payment_request_id
    left join public.users eb on eb.id = f.submitted_by
    left join public.users vb on vb.id = f.approved_by
    where a.order_submission_id = p_submission_id
  ) t;

  return jsonb_build_object(
    'submission_id',        p_submission_id,
    'submission_status',    v_sub.status,
    'grand_total',          v_total,
    'advance_base',         v_base,
    'total_before_gst',     v_sub.total_before_gst,
    'advance_base_missing', not v_base_ok,
    'verified_amount',      v_verified,
    'unverified_amount',    v_unverif,
    'attached_amount',      v_attached,
    'attached_rupees',      v_rupees,
    'usd_rate',             v_sub.usd_rate,
    'verified_percent',     case when not v_base_ok then null
                                 else trunc(v_verified * 100 / v_base, 2) end,
    'unverified_percent',   case when not v_base_ok then null
                                 else trunc(v_unverif  * 100 / v_base, 2) end,
    'attached_percent',     case when not v_base_ok then null
                                 else trunc(v_attached * 100 / v_base, 2) end,
    'needed_for_standard',  public.order_submission_payment_shortfall(v_base, v_verified),
    'needed_attached_for_submission',
                            public.order_submission_payment_shortfall(v_base, v_attached),
    'required_payment',     v_required,
    'meets_standard',       v_meets,
    'attached_meets_standard', v_attached_meets,
    'approval_position',    v_position,
    'submission_position',  v_sub_position,
    'order_gate_cleared',   (v_base_ok and (v_meets or v_exc_current)),
    'pi_approved',          v_pi_approved,
    'pi_approved_at',       case when v_pi_approved then v_sub.pi_approved_at end,
    'pi_approved_by',       case when v_pi_approved then v_sub.pi_approved_by end,
    'pi_approved_by_name',  case when v_pi_approved then v_pi_approver end,
    'pending_balance',      case when v_total is null then null
                                 else greatest(v_total - v_verified, 0) end,
    'standard_percent',     public.order_submission_standard_advance_percent(),
    'advance_condition',    v_sub.advance_condition,
    'exception_status',     v_sub.advance_exception_status,
    'exception_current',    v_exc_current,
    'exception_reason',     v_sub.advance_exception_reason,
    'exception_rejection_reason', v_sub.advance_exception_rejection_reason,
    'payment_terms',        v_sub.payment_terms,
    'billing_terms',        v_sub.billing_terms,
    'can_view_all_finance', v_fin_all,
    'payments',             v_rows
  );
end;
$function$;

create or replace function public.pi_submissions_advance_percent(p_submission_ids uuid[])
returns table (submission_id uuid, attached_percent numeric)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  -- A list page is a working set (the page reads at most 200). A bound keeps
  -- this from being used as a bulk probe.
  if coalesce(array_length(p_submission_ids, 1), 0) > 500 then
    raise exception 'TOO_MANY_SUBMISSIONS: at most 500 PIs per call.' using errcode = '22023';
  end if;

  return query
  select
    s.id,
    case
      when s.total_before_gst is not null
           and s.total_before_gst <> 'NaN'::numeric
           and s.total_before_gst > 0
           and s.total_before_gst <= coalesce(s.grand_total, s.total_before_gst)
      then trunc(coalesce(p.attached, 0) * 100 / s.total_before_gst, 2)
      else null
    end
  from public.order_submissions s
  left join lateral (
    select sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, s.usd_rate)) as attached
    from public.finance_payment_allocations a
    join public.finance_payment_requests f on f.id = a.payment_request_id
    where a.order_submission_id = s.id
      and a.status = 'active'
      and (public.finance_payment_status_is_verified(f.status)
           or f.status in ('pending_approval', 'needs_clarification'))
  ) p on true
  where s.id = any (p_submission_ids)
    and public.can_view_order_submission(s.id);
end;
$$;

create or replace function public.order_payment_plan_read(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_sub public.order_submissions%rowtype;
  v_items jsonb;
  v_plan jsonb;
  v_lots jsonb;
  v_fin jsonb;
  v_client jsonb;
begin
  perform public.order_payment_plan_assert(p_order_id, false);

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  select * into v_sub from public.order_submissions where id = v_order.source_order_submission_id;
  if not found then
    return jsonb_build_object('found', true, 'has_pi', false,
                              'order', jsonb_build_object('id', v_order.id, 'display_number', v_order.display_number));
  end if;

  -- A product whose fabric the client sends has no fabric rate of its own; a part BOE still supplies is shared like any other cost.
  select coalesce(v.proposal -> 'client_fabric', '{}'::jsonb) into v_client
    from public.order_pi_versions v where v.submission_id = v_sub.id and v.status = 'approved';

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_sequence', coalesce(nullif(btrim(i.item_sequence), ''), i.id::text),
           'product_name', i.product_name,
           'quantity', i.quantity,
           'rate', i.cost_per_piece,
           'line_total', i.total_amount,
           'dimensions', i.dimensions,
           'material', i.material,
           'fabric_metres_per_piece', case when coalesce(v_client, '{}'::jsonb) ? coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) then null
             else coalesce(f.typed_fabric_metres_per_piece, f.sheet_fabric_metres_per_piece) end,
           'fabric_price_per_metre', case when coalesce(v_client, '{}'::jsonb) ? coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) then null
             else coalesce(f.typed_fabric_price_per_metre, f.sheet_fabric_price_per_metre) end,
           'packing_cost_per_piece', coalesce(f.typed_packing_cost_per_piece, f.sheet_packing_cost_per_piece),
           'packing_type', coalesce(f.typed_packing_type, f.sheet_packing_type),
           'finish_specs', case when f.typed_finish is not null and jsonb_array_length(f.typed_finish) > 0
                                then f.typed_finish else coalesce(f.sheet_finish, '[]'::jsonb) end
         ) order by i.sort_order), '[]'::jsonb)
    into v_items
    from public.order_submission_items i
    left join public.order_submission_fabric_finish_lines f
      on f.submission_id = i.submission_id
     and f.item_sequence = coalesce(nullif(btrim(i.item_sequence), ''), i.id::text)
   where i.submission_id = v_sub.id;

  select jsonb_build_object(
           'pending_percent', p.pending_percent,
           'billing_percent', p.billing_percent,
           'advance_account_override', p.advance_account_override,
           'advance_cash_override', p.advance_cash_override,
           'note', p.note,
           'updated_at', p.updated_at)
    into v_plan
    from public.order_payment_plans p
   where p.order_id = p_order_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'lot_no', t.lot_no,
           'status', t.status,
           'planned_on', t.planned_on,
           'dispatched_on', t.dispatched_on,
           'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                         'item_sequence', l.item_sequence, 'quantity', l.quantity)
                         order by l.item_sequence), '[]'::jsonb)
                       from public.order_dispatch_lot_lines l where l.lot_id = t.id)
         ) order by t.lot_no), '[]'::jsonb)
    into v_lots
    from public.order_dispatch_lots t
   where t.order_id = p_order_id;

  select jsonb_build_object(
           'verified', coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, r.usd_rate, v_sub.usd_rate)) filter (where public.finance_payment_status_is_verified(r.status)), 0),
           'awaiting', coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, r.usd_rate, v_sub.usd_rate)) filter (where r.status in ('pending_approval', 'needs_clarification')), 0),
           'payment_count', count(*) filter (where r.status <> 'rejected'),
           'account_verified', coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, r.usd_rate, v_sub.usd_rate)) filter (
              where public.finance_payment_status_is_verified(r.status) and public.finance_payment_mode_is_account(r.payment_mode)), 0),
           'account_awaiting', coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, r.usd_rate, v_sub.usd_rate)) filter (
              where r.status in ('pending_approval', 'needs_clarification') and public.finance_payment_mode_is_account(r.payment_mode)), 0),
           'cash_verified', coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, r.usd_rate, v_sub.usd_rate)) filter (
              where public.finance_payment_status_is_verified(r.status) and not public.finance_payment_mode_is_account(r.payment_mode)), 0),
           'cash_awaiting', coalesce(sum(public.payment_counted_on_pi(a.allocated_amount, r.usd_rate, v_sub.usd_rate)) filter (
              where r.status in ('pending_approval', 'needs_clarification') and not public.finance_payment_mode_is_account(r.payment_mode)), 0))
    into v_fin
    from public.finance_payment_allocations a
    join public.finance_payment_requests r on r.id = a.payment_request_id
   where a.order_id = p_order_id
     and a.status = 'active'
     and r.deleted_at is null;

  return jsonb_build_object(
    'found', true,
    'has_pi', true,
    'order', jsonb_build_object(
      'id', v_order.id,
      'display_number', v_order.display_number,
      'status', v_order.status,
      'total_value', v_order.total_value,
      'client_name', v_sub.client_name),
    'pi', jsonb_build_object(
      'gross_product_amount', v_sub.gross_product_amount,
      'discount_amount', v_sub.discount_amount,
      'subtotal_after_discount', v_sub.subtotal_after_discount,
      'fabric_cost', v_sub.fabric_cost,
      'packing_cost', v_sub.packing_cost,
      'transportation_amount', v_sub.transportation_amount,
      'transportation_text', v_sub.transportation_text,
      'total_before_gst', v_sub.total_before_gst,
      'gst_amount', v_sub.gst_amount,
      'grand_total', v_sub.grand_total,
      'billing_percentage', v_sub.billing_percentage),
    'items', v_items,
    'plan', v_plan,
    'lots', v_lots,
    'finance', v_fin
  );
end;
$$;

create or replace function public.order_linked_payment_total(p_order_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when public.can_view_order_unscoped(p_order_id) or auth.uid() is null
    then coalesce((
      select sum(public.payment_counted_on_pi(a.allocated_amount, f.usd_rate, s.usd_rate))
        from public.finance_payment_allocations a
        join public.finance_payment_requests f on f.id = a.payment_request_id
        join public.orders o on o.id = a.order_id
        left join public.order_submissions s on s.id = o.source_order_submission_id
       where a.order_id = p_order_id
         and a.status = 'active'
         and public.finance_payment_status_is_verified(f.status)
    ), 0)
  end;
$$;

alter table public.finance_payment_request_activity_log
  drop constraint if exists finance_payment_request_activity_log_event_type_check;

alter table public.finance_payment_request_activity_log
  add constraint finance_payment_request_activity_log_event_type_check
  check (event_type in (
    'request_submitted',
    'order_linked',
    'order_unlinked',
    'order_link_changed',
    'order_request_linked',
    'order_request_unlinked',
    'target_changed',
    'status_changed',
    'collection_details_updated',
    'cash_handover_recorded',
    'allocation_created',
    'allocation_reversed',
    'allocation_moved',
    'request_deleted',
    'request_merged',
    'request_merged_in',
    'allocation_legacy_client_corrected',
    'payment_account_changed',
    'payment_usd_rate_set'
  ));

-- The rate moves the 40% check, so only set_payment_usd_rate writes it: never a direct write from a browser.
create or replace function public.finance_payment_requests_usd_rate_by_function()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.usd_rate is distinct from (case when tg_op = 'UPDATE' then old.usd_rate end) then
    raise exception 'PAYMENT_RATE_NOT_ALLOWED: the dollar rate is set through set_payment_usd_rate' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.finance_payment_requests_usd_rate_by_function() from public, anon, authenticated;
create trigger finance_payment_requests_usd_rate_by_function
  before insert or update on public.finance_payment_requests
  for each row execute function public.finance_payment_requests_usd_rate_by_function();

-- Who: an administrator or a payment approver at any time; the person who recorded it while it waits for Finance.
create or replace function public.set_payment_usd_rate(p_payment_id uuid, p_rate numeric)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_role  text;
  v_pay   public.finance_payment_requests%rowtype;
  v_order uuid;
  v_what  jsonb;
begin
  select u.role into v_role from public.users u
   where u.id = v_actor and u.is_active and coalesce(u.is_deleted, false) = false;
  if v_role is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_rate is not null and (p_rate = 'NaN'::numeric or p_rate < 1 or p_rate > 1000) then
    raise exception 'PAYMENT_RATE_INVALID: type the rupees per dollar, between 1 and 1000' using errcode = '22023';
  end if;
  select * into v_pay from public.finance_payment_requests where id = p_payment_id for update;
  -- One answer for missing and not allowed, so nobody learns that a payment exists.
  if not found or v_pay.deleted_at is not null
     or not (v_role = 'admin'
             or coalesce(public.actor_has_module_permission('finance', 'approve'), false)
             or (v_pay.submitted_by = v_actor and v_pay.status in ('pending_approval', 'needs_clarification'))) then
    raise exception 'PAYMENT_RATE_NOT_ALLOWED: this payment''s rate cannot be changed by you' using errcode = '42501';
  end if;
  p_rate := round(p_rate, 4);
  if v_pay.usd_rate is not distinct from p_rate then
    return jsonb_build_object('payment_id', v_pay.id, 'usd_rate', p_rate, 'changed', false);
  end if;

  update public.finance_payment_requests set usd_rate = p_rate, updated_at = now() where id = v_pay.id;
  v_what := jsonb_build_object('from_rate', v_pay.usd_rate, 'to_rate', p_rate);
  insert into public.finance_payment_request_activity_log (payment_request_id, actor_id, event_type, payload)
  values (v_pay.id, v_actor, 'payment_usd_rate_set', v_what);

  -- A verified payment that now counts for less can drop its Order under 40%: the same recheck a reversal gets.
  if public.finance_payment_status_is_verified(v_pay.status) then
    for v_order in
      select distinct a.order_id from public.finance_payment_allocations a
       where a.payment_request_id = v_pay.id and a.status = 'active' and a.order_id is not null
       order by a.order_id
    loop
      v_what := v_what || jsonb_build_object('payment_request_id', v_pay.id, 'change', 'payment_usd_rate');
      perform public.order_advance_exceptions_void_on_reduction(v_order, v_what);
      perform public.order_advance_hold_recheck(v_order, 'payment_changed', v_what);
    end loop;
  end if;
  return jsonb_build_object('payment_id', v_pay.id, 'usd_rate', p_rate, 'changed', true);
end;
$$;
revoke all on function public.set_payment_usd_rate(uuid, numeric) from public, anon;
grant execute on function public.set_payment_usd_rate(uuid, numeric) to authenticated;


do $$
declare
  f text;
begin
  foreach f in array array['public.replace_order_submission_parse(uuid, uuid, jsonb)', 'public.order_pi_content_keys()',
                           'public.order_page_bundle(uuid)'] loop
    if position('usd_rate' in pg_get_functiondef(f::regprocedure)) = 0 then
      raise exception 'SELF-CHECK FAILED: % does not carry usd_rate', f;
    end if;
  end loop;
  if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                 and p.proname = 'withdraw_order_pi_revision' and position('usd_rate' in p.prosrc) > 0) then
    raise exception 'SELF-CHECK FAILED: withdraw_order_pi_revision does not carry usd_rate';
  end if;
  if has_function_privilege('authenticated', 'public.replace_order_submission_parse(uuid, uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.replace_order_submission_parse(uuid, uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.order_page_bundle(uuid)', 'execute') then
    raise exception 'SELF-CHECK FAILED: a restated function became callable by a browser that could not call it';
  end if;
  foreach f in array array['public.order_submission_verified_payment(uuid)', 'public.order_submission_unverified_payment(uuid)',
                           'public.order_advance_position(uuid)', 'public.pi_submission_payment_summary(uuid)',
                           'public.pi_submissions_advance_percent(uuid[])', 'public.order_payment_plan_read(uuid)',
                           'public.order_linked_payment_total(uuid)'] loop
    if position('payment_counted_on_pi' in pg_get_functiondef(f::regprocedure)) = 0 then
      raise exception 'SELF-CHECK FAILED: % does not count an export payment in dollars', f;
    end if;
  end loop;
  -- $3,241.48 of $8,103.70 is 40%: received at 94.5, 93 or 88, it is still 40% of a PI at 93.
  if public.payment_counted_on_pi(306319.86, 94.5, 93) <> 301457.64
     or public.payment_counted_on_pi(285250.24, 88, 93) <> 301457.64
     or public.payment_counted_on_pi(100, 94.5, null) <> 100 or public.payment_counted_on_pi(100, null, 93) <> 100 then
    raise exception 'SELF-CHECK FAILED: payment_counted_on_pi';
  end if;
  if exists (select 1 from public.order_submissions where usd_rate is not null) then
    raise exception 'SELF-CHECK FAILED: an existing PI has a rate';
  end if;
end $$;
