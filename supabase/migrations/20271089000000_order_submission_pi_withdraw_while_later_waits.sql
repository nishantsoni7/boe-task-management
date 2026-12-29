-- 20271089000000: WITHDRAW A REVISED PI WHILE A LATER ONE WAITS
--
-- Owner, 29 Dec 2026, Order 556: V4 is with Operations, V5 (Sales' next change)
-- waits for the approver. "Withdraw request" on V4 was refused until V5 was
-- decided. It is now allowed: the version V4 replaced is in force again exactly
-- as before, and V4 closes as 'Merged into PI V5', because V5 was edited on top
-- of V4 and carries its changes. V5 keeps waiting, so ONE version goes to
-- Operations. (One revision may be open per Order, so V4 cannot wait too.)
--
-- Still refused (ORDER_PI_WITHDRAW_OTHER_OPEN): "Withdraw and send to sales"
-- while a later one waits (send that one back instead), and when either of the
-- two is an uploaded workbook, which need not carry the other's changes and
-- whose line ids say nothing about the product.
--
-- FUNCTION ONLY: withdraw_order_pi_revision() re-emitted from 20271017000000
-- with that check, the version's closing and two result keys changed. No table,
-- column or row changes; signature and grants stay.
--
-- ROLLBACK: re-run the function's definition in 20271017000000.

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

comment on function public.withdraw_order_pi_revision(uuid, boolean, text) is
  'An administrator (orders.approve_order) withdraws a revised PI that is in force but not accepted by Operations: the version it replaced is in force again exactly as it was, and the withdrawn one waits for a decision again, is rejected (send to Sales, comment required), or, when a later in-app revision already waits, closes as ''Merged into PI V<n>''. Writes pi_revision_withdrawn. 20271017000000, 20271089000000.';
revoke execute on function public.withdraw_order_pi_revision(uuid, boolean, text) from public, anon;
grant  execute on function public.withdraw_order_pi_revision(uuid, boolean, text) to authenticated;
