-- Sales: the company number's WhatsApp chat beside each lead, to read only (owner, 2 Jan 2027, after a clickable preview: "Yes, build it").
-- What the client writes and what is answered from the company phone (Meta's smb_message_echoes) is kept with the lead, and a lead
-- whose client wrote last, with no answer and no update since, says since when. Only numbers that are leads: a personal or
-- filtered chat is never kept here. Nothing is sent.
--
-- CHANGES
--   new table      sales_lead_chat (service role only), one row a message; goes with its lead
--   new functions  save_sales_lead_chat (service role only), sales_chat_needs_reply, sales_lead_chat_waiting (not for browsers)
--   replaced       sales_lead_row (+ chat_waiting_since), get_sales_lead (+ chat)
--   rows           none
-- ROLLBACK: run sales_lead_row from 20271107000000 and get_sales_lead from 20270722000000 again; then drop the three functions and the table.

begin;

create table public.sales_lead_chat (
  -- WhatsApp's own message id: a message delivered twice is one row.
  key text primary key check (length(key) between 1 and 220),
  lead_id uuid not null references public.sales_leads (id) on delete cascade,
  from_us boolean not null,
  kind text not null check (kind in ('text', 'photo', 'video', 'voice', 'file', 'other')),
  body text check (length(body) <= 4000),
  file_name text check (length(file_name) <= 200),
  at timestamptz not null,
  -- WhatsApp's times are whole seconds: two messages of the same second stay in the order they came.
  saved_no bigint generated always as identity
);
create index sales_lead_chat_lead_idx on public.sales_lead_chat (lead_id, at desc);
alter table public.sales_lead_chat enable row level security;
revoke all on table public.sales_lead_chat from public, anon, authenticated;
grant all on table public.sales_lead_chat to service_role;
comment on table public.sales_lead_chat is
  'The WhatsApp chat of a lead on the company number, both sides. Read through get_sales_lead only.';

-- "ok", "thanks", a thumbs up: the client is not waiting for an answer. Anything else, and any question mark, is.
create function public.sales_chat_needs_reply(p_kind text, p_body text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_kind <> 'text' or position('?' in coalesce(p_body, '')) > 0
    or btrim(regexp_replace(lower(coalesce(p_body, '')), '[\u2000-\u2bff\ufe0e\ufe0f\U0001F000-\U0001FAFF\s.,!;:()*_~''"-]+', ' ', 'g'))
       !~ '^((ok|okay|okey|k|kk|thanks|thank|thankyou|thx|tks|ty|you|u|so|very|much|a|lot|sure|noted|great|nice|good|fine|perfect|welcome|sir|madam|mam|maam|ji|theek|thik|hai|acha|accha|dhanyavad|dhanyawad|shukriya)( |$))*$';
$$;

-- Since when the client has waited: their first message that wants an answer after the last reply from the company phone and the
-- last update on the lead (a salesperson's own phone is not seen, so an update counts as an answer). Null = nobody waits.
create function public.sales_lead_chat_waiting(l public.sales_leads)
returns timestamptz
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select min(m.at)
  from public.sales_lead_chat m
  where m.lead_id = l.id and not m.from_us and l.stage not in ('converted', 'dead')
    and m.at > greatest(l.last_activity_at, (select max(u.at) from public.sales_lead_chat u where u.lead_id = l.id and u.from_us), '-infinity'::timestamptz)
    and public.sales_chat_needs_reply(m.kind, m.body);
$$;

-- Keeps the messages of one delivery. do = message | edit | delete; an edit and a delete name the message they change. A number that
-- is not a lead is passed over. Answers how many messages were new.
-- shortcut: a chat held in Filtered chats starts here from the day it becomes a lead; its earlier words are in the requirement.
create function public.save_sales_lead_chat(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r jsonb;
  v_key text;
  v_lead uuid;
  v_body text;
  v_kind text;
  v_rows integer;
  v_n integer := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'SALES_INVALID: Send up to 100 rows at a time.';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_key := left(nullif(btrim(r ->> 'key'), ''), 220);
    continue when v_key is null;
    if r ->> 'do' = 'delete' then
      delete from public.sales_lead_chat c where c.key = v_key;
      continue;
    end if;
    v_body := left(nullif(btrim(r ->> 'text'), ''), 4000);
    if r ->> 'do' = 'edit' then
      update public.sales_lead_chat c set body = v_body where c.key = v_key and (v_body is not null or c.kind <> 'text');
      continue;
    end if;
    v_kind := case when r ->> 'kind' in ('text', 'photo', 'video', 'voice', 'file') then r ->> 'kind' else 'other' end;
    continue when v_kind = 'text' and v_body is null;
    select l.id into v_lead from public.sales_leads l where l.phone_e164 = public.normalize_lead_phone(r ->> 'phone');
    continue when v_lead is null;
    insert into public.sales_lead_chat (key, lead_id, from_us, kind, body, file_name, at)
    values (v_key, v_lead, coalesce(r ->> 'from', '') = 'us', v_kind, v_body, left(nullif(btrim(r ->> 'file'), ''), 200),
      case when r ->> 'at' ~ '^[0-9]{9,11}$' then least(to_timestamp((r ->> 'at')::bigint), now()) else now() end)
    on conflict (key) do nothing;
    get diagnostics v_rows = row_count;
    v_n := v_n + v_rows;
    -- The words WhatsApp could not pass on at first have now come.
    delete from public.sales_lead_chat c where c.key = v_key || ':unreadable';
  end loop;
  return v_n;
end;
$$;

revoke all on function public.sales_chat_needs_reply(text, text) from public, anon, authenticated;
revoke all on function public.sales_lead_chat_waiting(public.sales_leads) from public, anon, authenticated;
revoke all on function public.save_sales_lead_chat(jsonb) from public, anon, authenticated;
grant execute on function public.save_sales_lead_chat(jsonb) to service_role;

-- As in 20271107000000, with chat_waiting_since. Its grants stay as they are.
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
    'read', (select r.read from public.sales_lead_reads r where r.lead_id = l.id),
    'chat_waiting_since', case when exists (select 1 from public.sales_lead_chat c where c.lead_id = l.id) then public.sales_lead_chat_waiting(l) end
  );
$$;

-- As in 20270722000000, with the chat. Its grants stay as they are.
create or replace function public.get_sales_lead(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require(null);
  v_row public.sales_leads;
begin
  select * into v_row from public.sales_leads where id = p_id;
  if v_row.id is null or not public.sales_lead_visible(v_row.assigned_to, v_row.created_by) then
    raise exception 'SALES_NOT_FOUND';
  end if;
  return jsonb_build_object(
    'lead', public.sales_lead_row(v_row),
    'can_work', v_row.assigned_to is not null and (
      v_row.assigned_to = v_uid
      or exists (select 1 from public.users u where u.id = v_uid and u.role = 'admin')
      or public.resolve_permission(v_uid, 'sales', 'assign')
    ),
    'quotation_sent', exists (
      select 1 from public.sales_lead_activities a where a.lead_id = p_id and a.kind = 'quotation' and a.undone_at is null
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'kind', e.kind, 'from_name', f.full_name, 'to_name', t.full_name,
        'detail', e.detail, 'actor_name', a.full_name, 'at', e.at
      ) order by e.at desc, e.id), '[]'::jsonb)
      from public.sales_lead_events e
      left join public.users f on f.id = e.from_user
      left join public.users t on t.id = e.to_user
      left join public.users a on a.id = e.actor
      where e.lead_id = p_id
    ),
    'activities', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'kind', x.kind, 'outcome', x.outcome, 'note', x.note, 'next_step', x.next_step,
        'next_due_on', x.next_due_on, 'actor_name', a.full_name, 'at', x.at,
        'files', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', f.id, 'name', f.file_name, 'type', f.mime_type, 'size', f.size_bytes, 'path', f.storage_path
          ) order by f.created_at, f.id)
          from public.sales_lead_attachments f where f.activity_id = x.id
        ), '[]'::jsonb)
      ) order by x.at desc, x.id), '[]'::jsonb)
      from public.sales_lead_activities x
      left join public.users a on a.id = x.actor
      where x.lead_id = p_id and x.undone_at is null
    ),
    -- The last 200 messages, oldest first, as a chat is read.
    'chat', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.key, 'from', case when c.from_us then 'us' else 'client' end, 'kind', c.kind, 'text', c.body, 'file', c.file_name, 'at', c.at
      ) order by c.at, c.saved_no), '[]'::jsonb)
      from (select * from public.sales_lead_chat m where m.lead_id = p_id order by m.at desc, m.saved_no desc limit 200) c
    ),
    'clickup', (
      select coalesce(jsonb_agg(i.raw order by i.imported_at), '[]'::jsonb)
      from public.sales_lead_imports i where i.lead_id = p_id
    )
  );
end;
$$;

do $$
begin
  if has_table_privilege('authenticated', 'public.sales_lead_chat', 'SELECT')
     or has_function_privilege('authenticated', 'public.save_sales_lead_chat(jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.sales_lead_row(public.sales_leads)', 'EXECUTE')
     or has_function_privilege('anon', 'public.get_sales_lead(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_sales_lead(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.save_sales_lead_chat(jsonb)', 'EXECUTE') then
    raise exception 'sales_lead_chat: the grants are not as planned';
  end if;
end $$;

commit;
