-- Sales, Add lead: photos and files with a repeat enquiry too (owner, 2026-12-07: "Add files to the repeat enquiry too").
--
-- 20270923000000 let the person who adds a new lead put the enquiry's files on it. When the number is already a lead, Add lead
-- offers "Same customer: record a repeat enquiry" (record_sales_lead_enquiry, 20270530000000) instead, and the files the person
-- had queued had nowhere to go. That person often does not hold the lead and may not even see it.
--
-- WHAT THIS CHANGES (no table, column, constraint, policy or row changes; two functions re-issued, same signatures and grants)
--   1. sales_lead_files_can_write: one more way in. Whoever recorded a repeat enquiry on a lead (an 'enquired_again' event
--      by them) may upload to that lead's folder for 30 minutes after recording it. Everything it allowed before is unchanged.
--   2. add_sales_lead_enquiry_files: the same person, in the same 30 minutes, may put those files on the lead. The entry reads
--      "Photos and files from the repeat enquiry." and, as before, moves nothing on the lead (no stage, follow-up, last
--      activity, contact or try). The ten-file limit now counts the files this person put on the lead through this function
--      in the last 30 minutes (for a new lead that is the same count as before: the window starts when the lead is added).
--
-- WHO SEES THE FILES: whoever sees the lead (unchanged). The person who recorded the enquiry may not be one of them; the
--   holder is, and is already told the lead came back (record_sales_lead_enquiry notifies them).
--
-- WRITE: nothing at apply time. No existing table or data is altered, so no backup is needed first (the owner's rule).
--
-- DEPLOY ORDER: apply BEFORE the code. The live screen never sends files with a repeat enquiry, so nothing it does changes.
--
-- ROLLBACK: re-run sections 1 and 2 of 20270923000000 (both functions). Entries already added stay.

-- ═══ 1. Who may upload ══════════════════════════════════════════════════════════════════════════════════════════════════

create or replace function public.sales_lead_files_can_write(p_lead text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and public.module_entry_open('sales')
     and exists (
       select 1 from public.sales_leads l
       where l.id::text = p_lead
         and (
           -- The rule of sales_lead_for_work (the holder, an Admin, or somebody who may allot), for an open lead somebody holds.
           (
             l.assigned_to is not null
             and l.stage not in ('converted', 'dead')
             and public.sales_lead_visible(l.assigned_to, l.created_by)
             and (
               l.assigned_to = auth.uid()
               or exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
               or public.resolve_permission(auth.uid(), 'sales', 'assign')
             )
           )
           -- The files that came with the enquiry: the person who added the lead, right after adding it (20270923000000).
           or (l.created_by = auth.uid() and l.created_at > now() - interval '30 minutes')
           -- The files that came with a repeat enquiry: the person who recorded it, right after recording it.
           or exists (
             select 1 from public.sales_lead_events e
             where e.lead_id = l.id and e.kind = 'enquired_again' and e.actor = auth.uid() and e.at > now() - interval '30 minutes'
           )
         )
     );
$$;

-- ═══ 2. The files on the lead ═══════════════════════════════════════════════════════════════════════════════════════════

create or replace function public.add_sales_lead_enquiry_files(p_id uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require('create');
  v_row public.sales_leads;
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
  v_new boolean;
  v_repeat boolean;
  v_activity uuid;
begin
  select * into v_row from public.sales_leads where id = p_id for update;
  if v_row.id is null then raise exception 'SALES_NOT_FOUND'; end if;
  v_new := v_row.created_by = v_uid and v_row.created_at > now() - interval '30 minutes';
  v_repeat := exists (
    select 1 from public.sales_lead_events e
    where e.lead_id = p_id and e.kind = 'enquired_again' and e.actor = v_uid and e.at > now() - interval '30 minutes'
  );
  if not v_new and not v_repeat then
    if v_row.created_by = v_uid then
      raise exception 'SALES_INVALID: Files can be added here only just after the lead is saved. Add them as an update on the Lead Board.';
    end if;
    raise exception 'SALES_NOT_FOUND';
  end if;

  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) = 0 then raise exception 'SALES_INVALID: Check the files and try again.'; end if;
  if exists (
    select 1 from jsonb_array_elements(v_files) f
    where jsonb_typeof(f) <> 'object'
       or coalesce(f->>'path', '') not like p_id::text || '/%'
       or length(coalesce(f->>'name', '')) not between 1 and 200
  ) then raise exception 'SALES_INVALID: Check the files and try again.'; end if;
  if (select count(distinct f->>'path') from jsonb_array_elements(v_files) f) <> jsonb_array_length(v_files) then
    raise exception 'SALES_INVALID: The same file is attached twice.';
  end if;
  if jsonb_array_length(v_files) + (
    select count(*) from public.sales_lead_attachments a
    join public.sales_lead_activities x on x.id = a.activity_id
    where a.lead_id = p_id and x.actor = v_uid and x.at > now() - interval '30 minutes'
      and x.note in ('Photos and files from the enquiry.', 'Photos and files from the repeat enquiry.')
  ) > 10 then raise exception 'SALES_INVALID: Attach up to 10 files to an enquiry.'; end if;
  if exists (
    select 1 from jsonb_array_elements(v_files) f
    where not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'sales-lead-files' and o.name = f->>'path' and o.owner_id = auth.uid()::text
    )
  ) then raise exception 'SALES_INVALID: A file has not finished uploading. Try again.'; end if;

  -- One entry in the activity, and nothing else on the lead moves: written directly, not through sales_lead_record.
  -- 'prior' is the lead as it is, so even an Undo of this entry would put nothing back.
  insert into public.sales_lead_activities (lead_id, kind, outcome, note, next_step, next_due_on, actor, prior)
  values (p_id, 'note', 'note',
          case when v_new then 'Photos and files from the enquiry.' else 'Photos and files from the repeat enquiry.' end,
          v_row.next_step, v_row.next_due_on, v_uid, jsonb_build_object(
    'stage', v_row.stage, 'stage_changed_at', v_row.stage_changed_at, 'next_step', v_row.next_step, 'next_due_on', v_row.next_due_on,
    'first_attempt_at', v_row.first_attempt_at, 'first_contact_at', v_row.first_contact_at, 'last_activity_at', v_row.last_activity_at,
    'last_kind', v_row.last_kind, 'no_answer_streak', v_row.no_answer_streak
  ))
  returning id into v_activity;

  -- The size and the type come from the stored object, never from the browser.
  insert into public.sales_lead_attachments (lead_id, activity_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  select p_id, v_activity, o.name, f->>'name',
         coalesce(nullif(o.metadata->>'mimetype', ''), 'application/octet-stream'), (o.metadata->>'size')::bigint, v_uid
  from jsonb_array_elements(v_files) f
  join storage.objects o on o.bucket_id = 'sales-lead-files' and o.name = f->>'path';

  return jsonb_build_object('status', 'saved', 'activity_id', v_activity, 'files', jsonb_array_length(v_files));
exception
  when check_violation or not_null_violation or unique_violation then raise exception 'SALES_INVALID: Check the files and try again.';
end;
$$;

-- create or replace keeps the grants; checked anyway.

-- ═══ 3. Self-checks (they run when the migration is applied) ════════════════════════════════════════════════════════════

do $$
declare
  v_write text := pg_get_functiondef('public.sales_lead_files_can_write(text)'::regprocedure);
  v_add text := pg_get_functiondef('public.add_sales_lead_enquiry_files(uuid, jsonb)'::regprocedure);
begin
  if position('enquired_again' in v_write) = 0 or position('l.created_at > now() - interval ''30 minutes''' in v_write) = 0
     or position('resolve_permission(auth.uid(), ''sales'', ''assign'')' in v_write) = 0 then
    raise exception 'SALES_REPEAT_FILES: sales_lead_files_can_write must keep both earlier rules and add the repeat enquiry';
  end if;
  if position('Photos and files from the repeat enquiry.' in v_add) = 0 or position('sales_lead_record(' in v_add) > 0 then
    raise exception 'SALES_REPEAT_FILES: add_sales_lead_enquiry_files must name the repeat enquiry and move nothing on the lead';
  end if;
  if has_function_privilege('anon', 'public.add_sales_lead_enquiry_files(uuid, jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.sales_lead_files_can_write(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.add_sales_lead_enquiry_files(uuid, jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.sales_lead_files_can_write(text)', 'EXECUTE') then
    raise exception 'SALES_REPEAT_FILES: signed-in people only';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.add_sales_lead_enquiry_files(uuid, jsonb)'::regprocedure)
     or not (select p.prosecdef from pg_proc p where p.oid = 'public.sales_lead_files_can_write(text)'::regprocedure) then
    raise exception 'SALES_REPEAT_FILES: both functions are security definer';
  end if;
end $$;
