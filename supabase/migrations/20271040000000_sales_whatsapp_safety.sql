-- 20271039000000_sales_whatsapp_safety.sql
--
-- Sales: no WhatsApp lead may be missed (owner, 2026-12-19, before the company number is connected: "none of the leads
-- should be missed in any case"). Four gaps were found by reading the capture (20270609000000, 20270613000000) against
-- Meta's reference:
--
--   1. A customer's FIRST message to a number that stays in the WhatsApp Business app can arrive as "unsupported" (error
--      131060, "currently unavailable"); Meta says it clears within seconds and later messages arrive normally. The parser
--      dropped it, so a buyer who wrote once was lost. The route now sends it as a held chat with the reason below; the
--      next readable message is judged with it as usual. One that is still alone after 10 minutes becomes a lead tagged
--      Check and the allotters are told to read it on the company phone (sales_whatsapp_promote_unread).
--   2. A customer with a WhatsApp username has no number in the delivery (only a user id). No number, no lead: the
--      allotters are told, once in 3 days per customer (sales_whatsapp_hidden_chats).
--   3. A chat the database refused was answered 200 and forgotten. Every delivery Meta signs is now kept for 30 days
--      (sales_whatsapp_deliveries) with what became of it, so anything can be read again.
--   4. Nobody was told when chats stopped arriving, when a delivery could not be saved, or when the judge was failing.
--      sales_whatsapp_watch (called by the two daily Sales alert runs) tells every Admin.
--
-- capture_sales_chats and sales_chat_context are NOT replaced. Nothing here sends a message or reads Meta.
--
-- New tables (row level security on, no browser access): sales_whatsapp_deliveries, sales_whatsapp_hidden.
-- New, service role only: sales_whatsapp_delivery_in(text, jsonb), sales_whatsapp_delivery_out(text, jsonb, boolean),
--   sales_whatsapp_hidden_chats(jsonb), sales_whatsapp_watch(text).
-- New, internal: sales_whatsapp_promote_unread(), sales_whatsapp_tell_admins(text, text).
-- New, Admin only: sales_whatsapp_status().
--
-- ROLLBACK: drop function public.sales_whatsapp_status(), public.sales_whatsapp_watch(text),
--   public.sales_whatsapp_hidden_chats(jsonb), public.sales_whatsapp_delivery_out(text, jsonb, boolean),
--   public.sales_whatsapp_delivery_in(text, jsonb), public.sales_whatsapp_promote_unread(),
--   public.sales_whatsapp_tell_admins(text, text);
--   drop table public.sales_whatsapp_hidden; drop table public.sales_whatsapp_deliveries;
--   Leads and notifications it created stay. The route of the same pull request must be reverted first.

-- ═══ 1. Every delivery, kept before it is read ══════════════════════════════════════════════════════════════════

create table public.sales_whatsapp_deliveries (
  -- SHA-256 of the body as it arrived: Meta sends the same bytes again when it retries.
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  body jsonb not null,
  received_at timestamptz not null default now(),
  tries integer not null default 1,
  -- received = not finished yet (Meta will retry); done = saved; problem = answered 200 with something left unsaved.
  status text not null default 'received' check (status in ('received', 'done', 'problem')),
  result jsonb,
  done_at timestamptz,
  -- When the Admins were told about a delivery that is a problem or never finished.
  told_at timestamptz
);
create index sales_whatsapp_deliveries_received_idx on public.sales_whatsapp_deliveries (received_at desc);

alter table public.sales_whatsapp_deliveries enable row level security;
revoke all on table public.sales_whatsapp_deliveries from public, anon, authenticated;
grant all on table public.sales_whatsapp_deliveries to service_role;

comment on table public.sales_whatsapp_deliveries is
  'Every WhatsApp delivery Meta signed, as it arrived, for 30 days. Service role only: it holds numbers and messages.';

-- A customer whose number WhatsApp hides. Only what stops the allotters being told again for every message.
create table public.sales_whatsapp_hidden (
  wa_user text primary key check (length(wa_user) between 1 and 200),
  told_at timestamptz not null default now()
);

alter table public.sales_whatsapp_hidden enable row level security;
revoke all on table public.sales_whatsapp_hidden from public, anon, authenticated;
grant all on table public.sales_whatsapp_hidden to service_role;

-- ═══ 2. A first message WhatsApp could not pass on ══════════════════════════════════════════════════════════════

-- The route holds such a chat with exactly this reason (UNREADABLE in src/lib/salesLeads/classify.ts; a test keeps the
-- two the same). Alone for 10 minutes, it becomes a lead tagged Check: a person reads it on the company phone.
create function public.sales_whatsapp_promote_unread()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  h public.sales_whatsapp_held;
  v_lead uuid;
  v_n integer := 0;
begin
  for h in
    select * from public.sales_whatsapp_held x
    where x.reason = 'WhatsApp could not pass the message on' and x.last_at < now() - interval '10 minutes'
    for update skip locked
  loop
    if not exists (select 1 from public.sales_leads l where l.phone_e164 = h.phone_e164) then
      insert into public.sales_leads (phone_e164, source, name, requirement, wa_tag, wa_reason)
      values (h.phone_e164, 'whatsapp', h.name,
        left(nullif((select string_agg(t.x ->> 'text', E'\n' order by t.ord)
                     from jsonb_array_elements(h.messages) with ordinality as t(x, ord)
                     where nullif(t.x ->> 'text', '') is not null), ''), 4000),
        'check', h.reason)
      returning id into v_lead;
      insert into public.sales_lead_events (lead_id, kind, detail) values (v_lead, 'added', 'WhatsApp chat');
      -- The message ids stay remembered, so a delivery Meta sends again counts once.
      insert into public.sales_lead_import_refs (ref, lead_id, at)
      select 'wa:' || (t.x ->> 'key'), v_lead, h.last_at
      from jsonb_array_elements(h.messages) as t(x)
      where nullif(t.x ->> 'key', '') is not null
      on conflict (ref) do nothing;
      perform public.sales_lead_tell_allotters(v_lead, 'sales_lead_waiting', 'WhatsApp chat to check',
        left(coalesce(h.name, h.phone_e164) || '. WhatsApp could not pass the message on. Read it on the company phone and allot it if it is a lead.', 300));
      v_n := v_n + 1;
    end if;
    delete from public.sales_whatsapp_held x where x.id = h.id;
  end loop;
  return v_n;
end;
$$;

-- ═══ 3. Keeping a delivery ══════════════════════════════════════════════════════════════════════════════════════

-- Called by the route as soon as Meta's signature is proven, before anything is read. Answers the status the delivery
-- had: 'done' means this exact body was saved before (Meta did not hear our answer), so the route does nothing more.
create function public.sales_whatsapp_delivery_in(p_hash text, p_body jsonb)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_status text;
begin
  select d.status into v_status from public.sales_whatsapp_deliveries d where d.hash = p_hash;
  if v_status is not null then
    update public.sales_whatsapp_deliveries d set tries = d.tries + 1 where d.hash = p_hash;
    return v_status;
  end if;

  delete from public.sales_whatsapp_deliveries d where d.received_at < now() - interval '30 days';
  delete from public.sales_whatsapp_hidden x where x.told_at < now() - interval '30 days';
  insert into public.sales_whatsapp_deliveries (hash, body) values (p_hash, p_body) on conflict (hash) do nothing;

  -- Housekeeping that must never stop a delivery from being kept.
  begin
    perform public.sales_whatsapp_promote_unread();
  exception when others then null;
  end;
  return 'received';
end;
$$;

create function public.sales_whatsapp_delivery_out(p_hash text, p_result jsonb, p_problem boolean)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.sales_whatsapp_deliveries d
  set status = case when p_problem then 'problem' else 'done' end, result = p_result, done_at = now()
  where d.hash = p_hash;
$$;

-- ═══ 4. Telling people ══════════════════════════════════════════════════════════════════════════════════════════

-- An alarm about the WhatsApp connection itself goes to every Admin. The title starts with "WhatsApp alarm": the
-- notification list reads that to open Control Center > WhatsApp connection instead of the Lead Master.
create function public.sales_whatsapp_tell_admins(p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare x record;
begin
  for x in select u.id from public.users u where u.is_active and u.role = 'admin' loop
    perform public.sales_lead_notify(x.id, null, 'sales_lead_waiting', left(p_title, 120), left(p_body, 300));
  end loop;
end;
$$;

-- Rows, up to 100 at a time: { key, user, name, message }. user is WhatsApp's id for a customer whose number is hidden.
-- shortcut: a hidden-number chat is only a notice (the chat itself is on the company phone); give it a list of its own
-- when the 7-day comparison shows they are common.
create function public.sales_whatsapp_hidden_chats(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r jsonb;
  v_user text;
  v_msg text;
  v_n integer := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'SALES_INVALID: Send up to 100 rows at a time.';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_user := left(nullif(btrim(r ->> 'user'), ''), 200);
    if v_user is null then continue; end if;
    -- Told about this customer in the last 3 days: the conversation goes on in WhatsApp.
    if exists (select 1 from public.sales_whatsapp_hidden x where x.wa_user = v_user and x.told_at > now() - interval '3 days') then
      continue;
    end if;
    insert into public.sales_whatsapp_hidden (wa_user) values (v_user)
    on conflict (wa_user) do update set told_at = now();
    v_msg := left(nullif(btrim(r ->> 'message'), ''), 4000);
    perform public.sales_lead_tell_allotters(null, 'sales_lead_waiting', 'WhatsApp chat from a hidden number',
      left(coalesce(left(nullif(btrim(r ->> 'name'), ''), 120), 'A customer')
        || ' wrote on WhatsApp but hides their number, so it could not become a lead. Read the chat on the company phone and add the lead by hand.'
        || coalesce(' ' || v_msg, ''), 300));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Called by the two daily Sales alert runs (/api/sales/alerts/morning and /evening). Returns how many alarms it raised.
create function public.sales_whatsapp_watch(p_slot text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Kolkata';
  v_last timestamptz;
  v_n integer;
  v_sent integer := 0;
begin
  perform public.sales_whatsapp_promote_unread();

  -- 1. A delivery that was answered with something unsaved, or that never finished within the hour.
  with t as (
    update public.sales_whatsapp_deliveries d set told_at = now()
    where d.told_at is null
      and (d.status = 'problem' or (d.status = 'received' and d.received_at < now() - interval '1 hour'))
    returning 1
  ) select count(*) into v_n from t;
  if v_n > 0 then
    perform public.sales_whatsapp_tell_admins('WhatsApp alarm: a chat could not be saved',
      v_n || case when v_n = 1 then ' WhatsApp delivery was' else ' WhatsApp deliveries were' end
        || ' not saved in full. Nothing is lost: each is kept for 30 days. Ask Claude to read it again, and check the company phone meanwhile.');
    v_sent := v_sent + 1;
  end if;

  if p_slot = 'evening' then
    -- 2. Silence. Only on a working day, and only while the number was alive in the last 14 days.
    select max(d.received_at) into v_last from public.sales_whatsapp_deliveries d;
    if extract(isodow from v_now)::integer = any ((select s.days from public.sales_auto_allot s)::integer[])
       and v_last < now() - interval '24 hours' and v_last > now() - interval '14 days' then
      perform public.sales_whatsapp_tell_admins('WhatsApp alarm: no chats are arriving',
        'No WhatsApp chat has reached BOE One since ' || to_char(v_last at time zone 'Asia/Kolkata', 'FMDD Mon, HH12:MI am')
          || '. Check that the company phone is on and still connected (WhatsApp Business > Settings > Account > Business Platform). Until then, add leads by hand.');
      v_sent := v_sent + 1;
    end if;

    -- 3. The judge. Its fallback reason is FALLBACK in src/lib/salesLeads/classify.ts (a test keeps the two the same).
    select count(*) into v_n from public.sales_leads l
    where l.source = 'whatsapp' and l.wa_reason = 'Could not be checked automatically' and l.created_at > now() - interval '24 hours';
    if v_n >= 3 then
      perform public.sales_whatsapp_tell_admins('WhatsApp alarm: the lead check is not working',
        v_n || ' WhatsApp chats since yesterday could not be checked automatically, so they were saved as Check leads. No lead is lost. The usual cause is that the Claude credit has run out.');
      v_sent := v_sent + 1;
    end if;
  end if;
  return v_sent;
end;
$$;

-- ═══ 5. Control Center > WhatsApp connection ════════════════════════════════════════════════════════════════════

-- Times and counts only: no number, name or message.
create function public.sales_whatsapp_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.is_active) then
    raise exception 'SALES_FORBIDDEN' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'last_at', (select max(d.received_at) from public.sales_whatsapp_deliveries d),
    'today', (select count(*) from public.sales_whatsapp_deliveries d
              where d.received_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
    'not_saved', (select count(*) from public.sales_whatsapp_deliveries d
                  where d.status = 'problem' or (d.status = 'received' and d.received_at < now() - interval '1 hour'))
  );
end;
$$;

-- ═══ 6. Who may call what ═══════════════════════════════════════════════════════════════════════════════════════

revoke all on function public.sales_whatsapp_promote_unread() from public, anon, authenticated;
revoke all on function public.sales_whatsapp_tell_admins(text, text) from public, anon, authenticated;
revoke all on function public.sales_whatsapp_delivery_in(text, jsonb) from public, anon, authenticated;
revoke all on function public.sales_whatsapp_delivery_out(text, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.sales_whatsapp_hidden_chats(jsonb) from public, anon, authenticated;
revoke all on function public.sales_whatsapp_watch(text) from public, anon, authenticated;
grant execute on function public.sales_whatsapp_delivery_in(text, jsonb) to service_role;
grant execute on function public.sales_whatsapp_delivery_out(text, jsonb, boolean) to service_role;
grant execute on function public.sales_whatsapp_hidden_chats(jsonb) to service_role;
grant execute on function public.sales_whatsapp_watch(text) to service_role;

revoke all on function public.sales_whatsapp_status() from public, anon;
grant execute on function public.sales_whatsapp_status() to authenticated;

-- ═══ 7. Self-checks ═════════════════════════════════════════════════════════════════════════════════════════════

do $$
declare v_fn text;
begin
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.sales_whatsapp_deliveries'::regclass)
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.sales_whatsapp_hidden'::regclass) then
    raise exception 'SALES_WHATSAPP_SAFETY: row level security must be on for both tables';
  end if;
  if has_table_privilege('authenticated', 'public.sales_whatsapp_deliveries', 'SELECT')
     or has_table_privilege('anon', 'public.sales_whatsapp_deliveries', 'SELECT')
     or has_table_privilege('authenticated', 'public.sales_whatsapp_hidden', 'SELECT')
     or has_table_privilege('anon', 'public.sales_whatsapp_hidden', 'SELECT') then
    raise exception 'SALES_WHATSAPP_SAFETY: a browser must not read the kept deliveries';
  end if;
  foreach v_fn in array array[
    'public.sales_whatsapp_delivery_in(text, jsonb)', 'public.sales_whatsapp_delivery_out(text, jsonb, boolean)',
    'public.sales_whatsapp_hidden_chats(jsonb)', 'public.sales_whatsapp_watch(text)'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'EXECUTE') or has_function_privilege('anon', v_fn, 'EXECUTE')
       or not has_function_privilege('service_role', v_fn, 'EXECUTE') then
      raise exception 'SALES_WHATSAPP_SAFETY: % is for the service role only', v_fn;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.sales_whatsapp_promote_unread()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.sales_whatsapp_tell_admins(text, text)', 'EXECUTE') then
    raise exception 'SALES_WHATSAPP_SAFETY: the two helpers are internal';
  end if;
  if has_function_privilege('anon', 'public.sales_whatsapp_status()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.sales_whatsapp_status()', 'EXECUTE') then
    raise exception 'SALES_WHATSAPP_SAFETY: the status is for signed-in people only (it asks for an Admin itself)';
  end if;
  -- The capture this file leans on is still the judging one.
  if not has_function_privilege('service_role', 'public.capture_sales_chats(jsonb)', 'EXECUTE')
     or position('wa_tag' in pg_get_functiondef('public.capture_sales_chats(jsonb)'::regprocedure)) = 0 then
    raise exception 'SALES_WHATSAPP_SAFETY: capture_sales_chats is not the 20270613000000 one';
  end if;
end $$;
