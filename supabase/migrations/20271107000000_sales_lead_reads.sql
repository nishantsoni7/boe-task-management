-- Sales: what AI read in a lead (owner, 2 Jan 2027, after a test on 50 past leads and a preview). AI takes the facts out of the
-- enquiry and the team's updates; the score out of 10 is a fixed rule in src/lib/salesLeads/score.ts. Advice only: nothing here
-- moves, closes or re-allots a lead, and no column of sales_leads is filled in by AI.
--
-- CHANGES
--   new table      sales_lead_reads (service role only), one row a lead
--   new triggers   sales_leads_read_due_new, sales_leads_read_due, sales_lead_activities_read_due: a change worth reading queues the lead
--   new functions  sales_lead_read_due (trigger), sales_lead_reads_claim, sales_lead_reads_done (service role only)
--   replaced       sales_lead_row (+ read), capture_sales_chats (a client's next messages in the first 3 days are kept)
--   rows           open leads that are not old are put in the queue once. No stored lead is changed.
-- ROLLBACK: drop the three triggers; run sales_lead_row from 20271103000000 and capture_sales_chats from 20270613000000 again; then
-- drop the three functions and the table.

begin;

create table public.sales_lead_reads (
  lead_id uuid primary key references public.sales_leads (id) on delete cascade,
  read jsonb check (read is null or (jsonb_typeof(read) = 'object' and length(read::text) <= 6000)),
  model text check (model is null or length(model) <= 80),
  read_at timestamptz,
  version int not null default 1,       -- goes up each time there is something new to read
  read_version int not null default 0,  -- the version the reading was made from; behind = waiting
  tries int not null default 0,
  tried_at timestamptz
);
create index sales_lead_reads_waiting_idx on public.sales_lead_reads (lead_id) where version > read_version;
alter table public.sales_lead_reads enable row level security;
revoke all on public.sales_lead_reads from public, anon, authenticated;
grant all on public.sales_lead_reads to service_role;

create function public.sales_lead_read_due()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.sales_lead_reads as r (lead_id)
  values (case tg_table_name when 'sales_leads' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'lead_id')::uuid end)
  on conflict (lead_id) do update set version = r.version + 1, tries = 0;
  return null;
exception when others then
  raise warning 'sales_lead_read_due: %', sqlerrm; -- a lead or an update is saved whatever happens here
  return null;
end;
$$;

create trigger sales_leads_read_due_new
  after insert on public.sales_leads
  for each row execute function public.sales_lead_read_due();
create trigger sales_leads_read_due
  after update of requirement, location, quantity, timeline, client_type, segment, contact_role on public.sales_leads
  for each row
  when ((old.requirement, old.location, old.quantity, old.timeline, old.client_type, old.segment, old.contact_role)
        is distinct from (new.requirement, new.location, new.quantity, new.timeline, new.client_type, new.segment, new.contact_role))
  execute function public.sales_lead_read_due();
-- "No answer" says nothing about the client, so it costs no reading. An undone update is read out again.
create trigger sales_lead_activities_read_due
  after insert or update of undone_at on public.sales_lead_activities
  for each row
  when (new.note is not null and new.outcome <> 'no_answer')
  execute function public.sales_lead_read_due();

-- Hands out the leads to read: one nobody has read yet comes first, and the newest lead first.
-- At most 800 leads in 24 hours, a spend guard (about Rs 300 a day at today's price). Three tries, then it waits for the next change.
create function public.sales_lead_reads_claim(p_limit int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_room int := least(greatest(coalesce(p_limit, 0), 0), 20,
    800 - (select count(*)::int from public.sales_lead_reads r where r.tried_at > now() - interval '24 hours'));
  v_out jsonb;
begin
  if v_room <= 0 then return '[]'::jsonb; end if;
  with next as (
    select r.lead_id
    from public.sales_lead_reads r
    join public.sales_leads l on l.id = r.lead_id
    where r.version > r.read_version and r.tries < 3
      and (r.tried_at is null or r.tried_at < now() - interval '3 minutes')
      and l.stage not in ('converted', 'dead') and not l.is_history
    order by (r.read is null) desc, l.created_at desc
    limit v_room
    for update of r skip locked
  ), claimed as (
    update public.sales_lead_reads r set tried_at = now(), tries = r.tries + 1
    from next n where r.lead_id = n.lead_id
    returning r.lead_id, r.version
  )
  select jsonb_agg(jsonb_build_object(
    'id', l.id, 'version', c.version,
    'requirement', l.requirement, 'location', l.location, 'quantity', l.quantity, 'timeline', l.timeline,
    'client_type', l.client_type, 'segment', l.segment, 'contact_role', l.contact_role,
    'notes', (select jsonb_agg(x.note order by x.at) from (
      select a.note, a.at from public.sales_lead_activities a
      where a.lead_id = l.id and a.undone_at is null and length(a.note) >= 4
      order by a.at desc limit 12) x)
  )) into v_out
  from claimed c join public.sales_leads l on l.id = c.lead_id;
  return coalesce(v_out, '[]'::jsonb);
end;
$$;

-- { id, version, read, model } keeps a reading. { id, service: true } gives the try back: the service failed, not the lead.
create function public.sales_lead_reads_done(p_results jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    if jsonb_typeof(r -> 'read') = 'object' then
      begin
        update public.sales_lead_reads x
        set read = r -> 'read', model = left(r ->> 'model', 80), read_at = now(), tries = 0,
            read_version = (r ->> 'version')::int
        where x.lead_id = (r ->> 'id')::uuid and x.read_version < (r ->> 'version')::int;
      exception when check_violation then null; -- one bad reading does not lose the others; the try is counted
      end;
    elsif r -> 'service' = 'true'::jsonb then
      update public.sales_lead_reads x set tries = greatest(x.tries - 1, 0) where x.lead_id = (r ->> 'id')::uuid;
    end if;
  end loop;
end;
$$;

revoke all on function public.sales_lead_read_due() from public, anon, authenticated;
revoke all on function public.sales_lead_reads_claim(int) from public, anon, authenticated;
revoke all on function public.sales_lead_reads_done(jsonb) from public, anon, authenticated;
grant execute on function public.sales_lead_reads_claim(int) to service_role;
grant execute on function public.sales_lead_reads_done(jsonb) to service_role;

-- As in 20271103000000, with what AI read.
create or replace function public.sales_lead_row(l public.sales_leads)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', l.id,
    'lead_no', l.lead_no,
    'received_on', l.received_on,
    'phone', l.phone_e164,
    'source', l.source,
    'name', l.name,
    'email', l.email,
    'location', l.location,
    'requirement', l.requirement,
    'assigned_to', l.assigned_to,
    'holder_name', (select u.full_name from public.users u where u.id = l.assigned_to),
    'assigned_at', l.assigned_at,
    'updated_at', l.updated_at,
    'stage', l.stage,
    'temperature', l.temperature,
    'segment', l.segment,
    'client_type', l.client_type,
    'contact_role', l.contact_role,
    'market', l.market,
    'quantity', l.quantity,
    'timeline', l.timeline,
    'expected_value_paise', l.expected_value_paise,
    'next_step', l.next_step,
    'next_due_on', l.next_due_on,
    'first_attempt_at', l.first_attempt_at,
    'first_contact_at', l.first_contact_at,
    'last_activity_at', l.last_activity_at,
    'last_kind', l.last_kind,
    'no_answer_streak', l.no_answer_streak,
    'enquired_again_at', l.enquired_again_at,
    'dead_reason', l.dead_reason,
    'dead_note', l.dead_note,
    'closed_at', l.closed_at,
    'is_history', l.is_history,
    'stuck', public.sales_lead_stuck(l),
    'premium', public.sales_lead_premium(l),
    'wa_tag', l.wa_tag,
    'wa_reason', l.wa_reason,
    'urgent', public.sales_lead_urgent(l),
    'old', public.sales_lead_is_old(l),
    'read', (select r.read from public.sales_lead_reads r where r.lead_id = l.id)
  );
$$;

-- As in 20270613000000, with a client's next messages kept for 3 days. Its grants stay as they are.
create or replace function public.capture_sales_chats(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r jsonb;
  v_verdict jsonb;
  v_kind text;
  v_cat text;
  v_reason text;
  v_tag text;
  v_phone text;
  v_ref text;
  v_extra text;
  v_row public.sales_leads;
  v_held public.sales_whatsapp_held;
  v_items jsonb;
  v_lead uuid;
  v_msg text;
  v_all text;
  v_name text;
  v_who text;
  v_ad text;
  v_headline text;
  v_how text;
  v_quiet boolean;
  v_check boolean;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_closed boolean;
  v_created integer := 0;
  v_repeat integer := 0;
  v_ignored integer := 0;
  v_already integer := 0;
  v_allotted integer := 0;
  v_held_n integer := 0;
  v_promoted integer := 0;
  v_failed jsonb := '[]'::jsonb;
  -- Given at once in working hours; otherwise the allotters hear what happens next (as for a website lead).
  v_open boolean := public.sales_auto_allot_open(false);
  v_note text := case
    when v_open then 'Nobody is free to take it now: allot it in Lead Master.'
    when (select s.is_on from public.sales_auto_allot s) then 'It will be allotted automatically next working morning.'
    else 'Allot it in Lead Master.'
  end;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'SALES_INVALID: Send up to 100 rows at a time.';
  end if;

  -- The words of a chat that is not a lead are not kept longer than 30 days after its last message.
  delete from public.sales_whatsapp_held h where h.last_at < now() - interval '30 days';

  for r in select value from jsonb_array_elements(p_rows) loop
    v_phone := public.normalize_lead_phone(r ->> 'phone');
    if v_phone is null then
      v_failed := v_failed || jsonb_build_object('key', left(r ->> 'key', 80), 'why', 'no valid number');
      continue;
    end if;
    v_ref := 'wa:' || coalesce(left(nullif(btrim(r ->> 'key'), ''), 200), md5(r::text));
    if exists (select 1 from public.sales_lead_import_refs x where x.ref = v_ref)
       or (nullif(btrim(r ->> 'key'), '') is not null and exists (
         select 1 from public.sales_whatsapp_held h
         where h.phone_e164 = v_phone
           and h.messages @> jsonb_build_array(jsonb_build_object('key', left(btrim(r ->> 'key'), 200)))
       )) then
      v_already := v_already + 1;
      continue;
    end if;

    begin
      v_msg := left(nullif(btrim(r ->> 'message'), ''), 4000);
      v_name := left(nullif(btrim(r ->> 'name'), ''), 120);
      v_ad := left(nullif(btrim(r ->> 'ad_id'), ''), 100);
      v_headline := left(nullif(btrim(r ->> 'ad_headline'), ''), 200);
      -- How the history says it came in: "Came in from the WhatsApp ad: Hotel furniture".
      v_how := case when v_ad is null then 'WhatsApp chat' else left('WhatsApp ad: ' || coalesce(v_headline, v_ad), 200) end;
      v_who := coalesce(v_name, v_phone);

      -- The verdict. None at all = the old behaviour: a lead, no tag. A chat from an ad is a lead whatever the verdict says.
      v_verdict := case when jsonb_typeof(r -> 'verdict') = 'object' then r -> 'verdict' else null end;
      v_kind := case when v_verdict ->> 'kind' in ('lead', 'other', 'unclear') then v_verdict ->> 'kind' else 'lead' end;
      if v_ad is not null then v_kind := 'lead'; end if;
      v_cat := case when v_verdict ->> 'category' in ('job_seeker', 'supplier', 'transport', 'service_seller', 'existing_customer', 'personal', 'other')
        then v_verdict ->> 'category' else 'other' end;
      v_reason := left(nullif(btrim(v_verdict ->> 'reason'), ''), 200);
      v_tag := case when v_verdict is null then null when v_kind = 'lead' then 'detected' else 'check' end;

      select * into v_row from public.sales_leads l where l.phone_e164 = v_phone for update;

      if v_row.id is null then
        select * into v_held from public.sales_whatsapp_held h where h.phone_e164 = v_phone for update;

        if v_kind = 'other' then
          -- Not a lead: kept apart, with the last 5 messages, for the Filtered chats list.
          v_items := coalesce(v_held.messages, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
            'key', left(btrim(coalesce(r ->> 'key', '')), 200), 'at', now(), 'text', left(coalesce(v_msg, ''), 600)));
          select coalesce(jsonb_agg(e.x order by e.ord), '[]'::jsonb) into v_items
          from (select t.x, t.ord from jsonb_array_elements(v_items) with ordinality as t(x, ord) order by t.ord desc limit 5) e;
          insert into public.sales_whatsapp_held as h (phone_e164, name, category, reason, messages)
          values (v_phone, v_name, v_cat, v_reason, v_items)
          on conflict (phone_e164) do update
            set name = coalesce(h.name, excluded.name), category = excluded.category, reason = excluded.reason,
                messages = excluded.messages, last_at = now();
          v_held_n := v_held_n + 1;
          continue;
        end if;

        -- A lead, or not sure: the words held so far come with it.
        v_all := v_msg;
        if v_held.id is not null then
          v_all := left(nullif(concat_ws(E'\n',
            (select string_agg(t.x ->> 'text', E'\n' order by t.ord)
             from jsonb_array_elements(v_held.messages) with ordinality as t(x, ord) where nullif(t.x ->> 'text', '') is not null),
            v_msg), ''), 4000);
          v_name := coalesce(v_name, v_held.name);
        end if;

        insert into public.sales_leads (phone_e164, source, name, requirement, wa_tag, wa_reason)
        values (v_phone, 'whatsapp', v_name, v_all, v_tag, v_reason)
        returning id into v_lead;
        delete from public.sales_whatsapp_held h where h.phone_e164 = v_phone;
        insert into public.sales_lead_events (lead_id, kind, detail) values (v_lead, 'added', v_how);
        if v_ad is not null then
          insert into public.sales_lead_ad_clicks (lead_id, ad_id, headline, source_url, ctwa_clid)
          values (v_lead, v_ad, v_headline, left(nullif(btrim(r ->> 'ad_url'), ''), 500), left(nullif(btrim(r ->> 'ctwa_clid'), ''), 500));
        end if;
        if v_kind = 'unclear' then
          -- Not given automatically: a person looks at the chat first.
          perform public.sales_lead_tell_allotters(v_lead, 'sales_lead_waiting', 'WhatsApp chat to check',
            left(v_who || '. Could not tell if this is a lead: check the chat and allot it if it is.' || coalesce(' ' || v_msg, ''), 300));
        elsif v_open and public.sales_lead_auto_allot(v_lead) is not null then
          v_allotted := v_allotted + 1;
        else
          perform public.sales_lead_tell_allotters(v_lead, 'sales_lead_waiting', 'New lead from WhatsApp',
            left(v_who || '. ' || v_note || coalesce(' ' || v_msg, ''), 300));
        end if;
        v_created := v_created + 1;
      else
        v_lead := v_row.id;
        delete from public.sales_whatsapp_held h where h.phone_e164 = v_phone;
        v_check := v_row.source = 'whatsapp' and v_row.wa_tag = 'check' and v_row.assigned_to is null
                   and v_row.stage not in ('converted', 'dead') and v_verdict is not null;

        if v_check then
          -- A chat nobody has picked up yet and could not be judged: it keeps listening. The words are added, and a lead
          -- verdict turns it into a lead that is given by the usual rule.
          update public.sales_leads l
          set requirement = case
                when v_msg is null then l.requirement
                when l.requirement is null then v_msg
                when position(left(v_msg, 200) in l.requirement) > 0 then l.requirement
                else left(l.requirement || E'\n\n' || v_msg, 4000)
              end,
              name = coalesce(l.name, v_name),
              wa_tag = case when v_kind = 'lead' then 'detected' else l.wa_tag end,
              wa_reason = coalesce(v_reason, l.wa_reason),
              updated_at = now()
          where l.id = v_lead;
          if v_ad is not null then
            insert into public.sales_lead_ad_clicks (lead_id, ad_id, headline, source_url, ctwa_clid)
            values (v_lead, v_ad, v_headline, left(nullif(btrim(r ->> 'ad_url'), ''), 500), left(nullif(btrim(r ->> 'ctwa_clid'), ''), 500));
          end if;
          if v_kind = 'lead' then
            if v_open and public.sales_lead_auto_allot(v_lead) is not null then
              v_allotted := v_allotted + 1;
            else
              perform public.sales_lead_tell_allotters(v_lead, 'sales_lead_waiting', 'New lead from WhatsApp',
                left(v_who || '. ' || v_note || coalesce(' ' || v_msg, ''), 300));
            end if;
            v_promoted := v_promoted + 1;
          else
            v_ignored := v_ignored + 1;
          end if;
        else
          -- Quiet = nothing from this client for 3 days: not a chat (any message remembered below counts), not a form, and
          -- the lead itself is older than that. Greatest ignores the nulls.
          v_quiet := greatest(
            v_row.created_at,
            v_row.enquired_again_at,
            (select max(x.at) from public.sales_lead_import_refs x where x.lead_id = v_lead and x.ref like 'wa:%')
          ) < now() - interval '3 days';

          if v_ad is null and not v_quiet then
            -- The conversation goes on in WhatsApp; the holder already has this client. In its first 3 days what they say is kept with
            -- the enquiry, because "250 seats, Jaipur" often comes second. Words like "ok" and "thanks" are not.
            if v_msg is not null and v_row.stage not in ('converted', 'dead')
               and greatest(v_row.created_at, v_row.enquired_again_at) > now() - interval '3 days'
               and (v_msg ~ '\d' or length(v_msg) >= 15)
               and position(left(v_msg, 200) in coalesce(v_row.requirement, '')) = 0
               and length(coalesce(v_row.requirement, '')) + length(v_msg) + 2 <= 4000 then
              update public.sales_leads l
              set requirement = concat_ws(E'\n\n', l.requirement, v_msg), updated_at = now()
              where l.id = v_lead;
            end if;
            v_ignored := v_ignored + 1;
          else
            v_closed := v_row.stage in ('converted', 'dead');
            update public.sales_leads l
            set stage = case when v_closed then 'new' else l.stage end,
                stage_changed_at = case when v_closed then now() else l.stage_changed_at end,
                dead_reason = case when v_closed then null else l.dead_reason end,
                dead_note = case when v_closed then null else l.dead_note end,
                closed_at = case when v_closed then null else l.closed_at end,
                next_step = case when l.assigned_to is null then l.next_step when v_closed then 'Call back' else l.next_step end,
                next_due_on = case when l.assigned_to is null then l.next_due_on when v_closed then v_today else least(l.next_due_on, v_today) end,
                is_history = false,
                name = coalesce(l.name, v_name),
                requirement = case
                  when v_msg is null then l.requirement
                  when l.requirement is null then v_msg
                  when position(left(v_msg, 200) in l.requirement) > 0 then l.requirement
                  else left(l.requirement || E'\n\n' || v_msg, 4000)
                end,
                enquired_again_at = now(),
                updated_at = now()
            where l.id = v_lead
            returning * into v_row;
            insert into public.sales_lead_events (lead_id, kind, detail) values (v_lead, 'enquired_again', v_how);
            if v_ad is not null then
              insert into public.sales_lead_ad_clicks (lead_id, ad_id, headline, source_url, ctwa_clid)
              values (v_lead, v_ad, v_headline, left(nullif(btrim(r ->> 'ad_url'), ''), 500), left(nullif(btrim(r ->> 'ctwa_clid'), ''), 500));
            end if;
            if v_row.assigned_to is not null and public.sales_lead_can_hold(v_row.assigned_to) then
              perform public.sales_lead_notify(v_row.assigned_to, v_lead, 'sales_lead_enquired_again', 'A lead enquired again',
                left(v_who || ' wrote on WhatsApp again. Call today.', 300));
            elsif v_open and public.sales_lead_auto_allot(v_lead) is not null then
              v_allotted := v_allotted + 1;
            else
              perform public.sales_lead_tell_allotters(v_lead, 'sales_lead_waiting', 'A lead came back on WhatsApp',
                left(v_who || '. ' || v_note || coalesce(' ' || v_msg, ''), 300));
            end if;
            v_repeat := v_repeat + 1;
          end if;
        end if;
      end if;

      -- Every message is remembered, the ignored ones too: it is how the next one knows the client is still talking.
      insert into public.sales_lead_import_refs (ref, lead_id, at) values (v_ref, v_lead, now());
      -- The other messages merged into this row by the route are remembered too, so a resend of any of them counts once.
      if jsonb_typeof(r -> 'keys') = 'array' then
        for v_extra in select jsonb_array_elements_text(r -> 'keys') loop
          insert into public.sales_lead_import_refs (ref, lead_id, at)
          values ('wa:' || left(v_extra, 200), v_lead, now())
          on conflict (ref) do nothing;
        end loop;
      end if;
    exception
      when check_violation or not_null_violation or invalid_text_representation or string_data_right_truncation then
        v_failed := v_failed || jsonb_build_object('key', left(r ->> 'key', 80), 'why', 'details the database refused');
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'repeat', v_repeat, 'ignored', v_ignored, 'already', v_already,
    'allotted', v_allotted, 'held', v_held_n, 'promoted', v_promoted, 'failed', v_failed);
end;
$$;

insert into public.sales_lead_reads (lead_id)
select l.id from public.sales_leads l
where l.stage not in ('converted', 'dead') and not l.is_history and not public.sales_lead_is_old(l)
on conflict (lead_id) do nothing;

do $$
begin
  if has_table_privilege('authenticated', 'public.sales_lead_reads', 'SELECT')
     or has_function_privilege('authenticated', 'public.sales_lead_reads_claim(int)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.sales_lead_reads_done(jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.capture_sales_chats(jsonb)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.capture_sales_chats(jsonb)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.sales_lead_reads_claim(int)', 'EXECUTE') then
    raise exception 'sales_lead_reads: the grants are not as planned';
  end if;
end $$;

commit;
