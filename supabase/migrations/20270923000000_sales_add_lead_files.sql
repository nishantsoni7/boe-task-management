-- Sales, Add lead: photos and files with a new lead (owner, 2026-12-07: "Need to given an option to attach images,
-- documents (single or multiple) with drag and drop functionality, copy and paste functionality").
--
-- WHAT THIS ADDS (no table, column, constraint, policy or row changes; one function re-issued, one new)
--   1. sales_lead_files_can_write (20270722000000) is re-issued with ONE more way in: the person who added a lead may upload
--      to that lead's folder for 30 minutes after adding it, whoever holds it and whatever their rights. Everything it
--      allowed before is unchanged (the holder, an Admin or somebody who may allot, on an open lead somebody holds).
--   2. add_sales_lead_enquiry_files(p_id, p_files): the files that came with the enquiry, put on the lead by the person who
--      added it, within those 30 minutes. They go on ONE entry of the lead's activity ("Photos and files from the enquiry."),
--      exactly as the files of an update do, so the Lead Board shows and opens them with no change.
--      The entry changes NOTHING on the lead: no stage, no follow-up, no "last activity", no contact or try. It is a 'note'
--      kind, which neither Day Close (calls and WhatsApp only) nor the quotation checks count.
--
-- HOW A FILE TRAVELS (as for an update): the browser saves the lead, uploads each file to "<lead id>/<random>-<name>"
--   (policy sales_lead_files_insert, which calls 1.), then calls 2. with the paths. 2. checks every path (this lead's
--   folder, the object exists, the caller uploaded it, no repeats, at most 10 files on the lead's enquiry) and writes the
--   entry and its file rows in one transaction, taking size and type from the stored object.
--
-- WRITE: nothing at apply time. No existing table or data is altered, so no backup is needed first (the owner's rule).
--
-- DEPLOY ORDER: apply BEFORE the code. The live Add lead screen sends no files and calls neither function differently.
--
-- ROLLBACK: drop function public.add_sales_lead_enquiry_files(uuid, jsonb); re-run section 3's sales_lead_files_can_write
--   from 20270722000000. Entries and files already added stay (they read like any update's files).

-- ═══ 1. Who may upload: also the person who has just added the lead ═════════════════════════════════════════════════════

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
           -- The files that came with the enquiry: the person who added the lead, right after adding it.
           or (l.created_by = auth.uid() and l.created_at > now() - interval '30 minutes')
         )
     );
$$;

-- ═══ 2. The enquiry's files on the new lead ═════════════════════════════════════════════════════════════════════════════
-- p_files is an array of {"path": "<lead id>/<object name>", "name": "<file name shown>"}, as for add_sales_lead_comment.

create function public.add_sales_lead_enquiry_files(p_id uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require('create');
  v_row public.sales_leads;
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
  v_activity uuid;
begin
  select * into v_row from public.sales_leads where id = p_id for update;
  if v_row.id is null or v_row.created_by is distinct from v_uid then raise exception 'SALES_NOT_FOUND'; end if;
  if v_row.created_at <= now() - interval '30 minutes' then
    raise exception 'SALES_INVALID: Files can be added here only just after the lead is saved. Add them as an update on the Lead Board.';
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
    where a.lead_id = p_id and x.actor = v_uid and x.at <= v_row.created_at + interval '30 minutes'
  ) > 10 then raise exception 'SALES_INVALID: Attach up to 10 files to a new lead.'; end if;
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
  values (p_id, 'note', 'note', 'Photos and files from the enquiry.', v_row.next_step, v_row.next_due_on, v_uid, jsonb_build_object(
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

revoke all on function public.add_sales_lead_enquiry_files(uuid, jsonb) from public, anon;
grant execute on function public.add_sales_lead_enquiry_files(uuid, jsonb) to authenticated;

-- ═══ 3. Self-checks (they run when the migration is applied) ════════════════════════════════════════════════════════════

do $$
declare v_def text := pg_get_functiondef('public.sales_lead_files_can_write(text)'::regprocedure);
begin
  if position('interval ''30 minutes''' in v_def) = 0 or position('resolve_permission(auth.uid(), ''sales'', ''assign'')' in v_def) = 0 then
    raise exception 'SALES_ADD_FILES: sales_lead_files_can_write must keep the old rule and add the new one';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.add_sales_lead_enquiry_files(uuid, jsonb)'::regprocedure)
     or not (select p.prosecdef from pg_proc p where p.oid = 'public.sales_lead_files_can_write(text)'::regprocedure) then
    raise exception 'SALES_ADD_FILES: both functions are security definer';
  end if;
  if has_function_privilege('anon', 'public.add_sales_lead_enquiry_files(uuid, jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.sales_lead_files_can_write(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.add_sales_lead_enquiry_files(uuid, jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.sales_lead_files_can_write(text)', 'EXECUTE') then
    raise exception 'SALES_ADD_FILES: signed-in people only';
  end if;
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
        and policyname in ('sales_lead_files_select', 'sales_lead_files_insert', 'sales_lead_files_delete_pending')) <> 3 then
    raise exception 'SALES_ADD_FILES: the three storage policies are unchanged';
  end if;
end $$;
