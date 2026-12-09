-- ═══════════════════════════════════════════════════════════════════════════
-- A note on each customization picture (owner, 2026-12-09, release 3).
--
-- Sales can say, in a line, what each picture is for ("fabric: Sula 102",
-- "legs 4 in taller"). The note is one more column on the picture row, so it
-- travels everywhere a picture already travels: the approved-PI version
-- snapshots store each row with to_jsonb(m), and every approval path rebuilds the
-- PI by passing that JSON back through replace_order_submission_parse. That
-- function is the ONE function restated here, in full (Postgres has no partial
-- redefinition), changed in exactly two lines: the insert writes 'note'.
--
-- ADDITIVE. A nullable column with no default (no table rewrite; every stored
-- picture keeps note = null), and the function text is the one from
-- 20270122000000 with that insert widened. Grants are unchanged: SERVICE ROLE
-- ONLY. No policy, trigger or other function is touched. A blank note is stored
-- as null; a note over 200 characters is refused by the column's own check.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
begin
  if to_regprocedure('public.replace_order_submission_parse(uuid, uuid, jsonb)') is null then
    raise exception 'PRECONDITION FAILED: replace_order_submission_parse is missing';
  end if;
  if position('anchor_row' in pg_get_functiondef('public.replace_order_submission_parse(uuid, uuid, jsonb)'::regprocedure)) = 0
     or position('img ->> ''note''' in pg_get_functiondef('public.replace_order_submission_parse(uuid, uuid, jsonb)'::regprocedure)) > 0 then
    raise exception 'PRECONDITION FAILED: replace_order_submission_parse is not the version this migration restates';
  end if;
end $$;

alter table public.order_submission_item_images
  add column if not exists note text;

alter table public.order_submission_item_images
  drop constraint if exists order_submission_item_images_note_shape;
alter table public.order_submission_item_images
  add constraint order_submission_item_images_note_shape
  check (note is null or (char_length(note) between 1 and 200 and note = btrim(note)));

comment on column public.order_submission_item_images.note is
  'A short note on what this picture is for (at most 200 characters, no surrounding spaces). Null when none. Written only by replace_order_submission_parse.';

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
    grand_total             = nullif(v_commercial ->> 'grand_total', '')::numeric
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
          'total_before_gst',        v_was.total_before_gst,
          'gst_amount',              v_was.gst_amount,
          'discount_amount',         v_was.discount_amount,
          'discount_label',          v_was.discount_label,
          'order_confirmation_date', v_was.order_confirmation_date,
          'due_date',                v_was.due_date,
          'workbook_sha256',         v_was.source_workbook_sha256),
        'after', jsonb_build_object(
          'grand_total',             v_now.grand_total,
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

revoke execute on function public.replace_order_submission_parse(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant  execute on function public.replace_order_submission_parse(uuid, uuid, jsonb)
  to service_role;

-- ═══ Self-checks: executed, so a failed apply aborts rather than half-applies ═══
do $$
declare
  v_def text := pg_get_functiondef('public.replace_order_submission_parse(uuid, uuid, jsonb)'::regprocedure);
begin
  if position('anchor_row, note' in v_def) = 0 or position('img ->> ''note''' in v_def) = 0 then
    raise exception 'SELF-CHECK FAILED: the restated function does not write note';
  end if;
  if has_function_privilege('authenticated', 'public.replace_order_submission_parse(uuid, uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.replace_order_submission_parse(uuid, uuid, jsonb)', 'execute') then
    raise exception 'SELF-CHECK FAILED: replace_order_submission_parse became client-callable';
  end if;
  if not has_function_privilege('service_role', 'public.replace_order_submission_parse(uuid, uuid, jsonb)', 'execute') then
    raise exception 'SELF-CHECK FAILED: service_role lost execute';
  end if;
  if (select count(*) from public.order_submission_item_images where note is not null) <> 0 then
    raise exception 'SELF-CHECK FAILED: existing pictures must have no note';
  end if;
end $$;
