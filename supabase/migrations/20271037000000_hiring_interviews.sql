-- 20271037000000_hiring_interviews.sql
--
-- Hiring, piece 4a: interviews, scorecards and private remarks (owner, 18 Dec 2026: "start piece 4", built in two
-- parts, interviewers see only their own candidates). Offer, joining, Make staff and alerts are piece 4b.
--
--   * hiring_interviews        one round with one candidate: round type, when, where, notes, status
--                              booked / done (came) / no_show / cancelled. Booked and changed by a Contributor ('edit').
--                              Booking a person who is New, Screening or Shortlisted moves them to Interview.
--   * hiring_interview_panel   who interviews (1-5 active staff). A panel member needs NO Hiring access: from the
--                              booking they see that candidate (details, resume, this round's cards) and nothing else.
--   * hiring_scorecards        one card per interviewer per round: five points 1-5, salary fit, decision, remarks.
--                              A panel member sees the other cards of that round only after submitting their own.
--   * hiring_private_notes     one private remark per person per candidate, readable by its author only.
--
-- Every one of these tables is closed to the browser (no select at all): the scorecards' blind rule and the private
-- notes cannot be enforced by a policy a Viewer could read around, so every read is a function below. The resume
-- bucket's read rule (hiring_file_can_read) now also admits a panel member of a live round with that candidate.
--
-- ROLLBACK (this piece only):
--   drop function public.hiring_people(), public.save_hiring_interview(uuid, jsonb),
--     public.set_hiring_interview_status(uuid, text), public.save_hiring_scorecard(uuid, jsonb),
--     public.save_hiring_private_note(uuid, text), public.my_hiring_interviews(), public.get_hiring_interview(uuid),
--     public.hiring_candidate_interviews(uuid), public.hiring_overdue_scorecards(),
--     public.hiring_on_panel(uuid), public.hiring_cards(uuid, uuid), public.hiring_interview_json(public.hiring_interviews, uuid);
--   restore hiring_file_can_read from 20271034000000;
--   drop table public.hiring_private_notes, public.hiring_scorecards, public.hiring_interview_panel, public.hiring_interviews;
--   delete the 'interview' history rows (append-only trigger disabled first), then restore the kind CHECK of 20271036000000.

do $$
begin
  if to_regclass('public.hiring_openings') is null then
    raise exception 'DEPENDENCY MISSING: 20271036000000_hiring_openings must be applied first';
  end if;
  if to_regclass('public.hiring_interviews') is not null then
    raise exception 'ALREADY APPLIED: hiring_interviews already exists';
  end if;
end $$;

-- ═══ 1. Tables ══════════════════════════════════════════════

create table public.hiring_interviews (
  id            uuid primary key default gen_random_uuid(),
  interview_no  bigint generated always as identity unique,
  candidate_id  uuid not null references public.hiring_candidates(id),
  opening_id    uuid references public.hiring_openings(id),
  round         text not null check (round in ('phone_round','first_meeting','trade_test','design_task','owner_round')),
  scheduled_at  timestamptz not null,
  place         text not null check (place in ('office','factory','video','phone')),
  place_detail  text check (place_detail is null or length(btrim(place_detail)) between 1 and 200),
  notes         text check (notes is null or length(notes) <= 500),
  status        text not null default 'booked' check (status in ('booked','done','no_show','cancelled')),
  created_by    uuid not null references public.users(id),
  created_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id),
  updated_at    timestamptz not null default now()
);
create index hiring_interviews_candidate_idx on public.hiring_interviews (candidate_id, scheduled_at desc);
create index hiring_interviews_when_idx on public.hiring_interviews (scheduled_at);
create trigger hiring_interviews_set_updated_at
  before update on public.hiring_interviews
  for each row execute function public.set_updated_at();

create table public.hiring_interview_panel (
  interview_id  uuid not null references public.hiring_interviews(id) on delete cascade,
  user_id       uuid not null references public.users(id),
  primary key (interview_id, user_id)
);
create index hiring_interview_panel_user_idx on public.hiring_interview_panel (user_id);

create table public.hiring_scorecards (
  id             uuid primary key default gen_random_uuid(),
  interview_id   uuid not null references public.hiring_interviews(id),
  interviewer_id uuid not null references public.users(id),
  skill          smallint not null check (skill between 1 and 5),
  experience     smallint not null check (experience between 1 and 5),
  communication  smallint not null check (communication between 1 and 5),
  attitude       smallint not null check (attitude between 1 and 5),
  stability      smallint not null check (stability between 1 and 5),
  salary_fit     text not null check (salary_fit in ('within','a_little_above','too_high')),
  decision       text not null check (decision in ('strong_yes','yes','maybe','no')),
  remarks        text check (remarks is null or length(remarks) <= 2000),
  submitted_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (interview_id, interviewer_id)
);

create table public.hiring_private_notes (
  candidate_id  uuid not null references public.hiring_candidates(id),
  author_id     uuid not null references public.users(id),
  body          text not null check (length(btrim(body)) between 1 and 4000),
  updated_at    timestamptz not null default now(),
  primary key (candidate_id, author_id)
);

alter table public.hiring_candidate_events
  drop constraint hiring_candidate_events_kind_check,
  add constraint hiring_candidate_events_kind_check
    check (kind in ('added','edited','files_added','file_removed','imported','stage','opening_added','opening_removed',
                    'screened','interview'));

-- Closed to the browser entirely: RLS on with no policy, and no privilege.
alter table public.hiring_interviews enable row level security;
alter table public.hiring_interview_panel enable row level security;
alter table public.hiring_scorecards enable row level security;
alter table public.hiring_private_notes enable row level security;
revoke all on public.hiring_interviews, public.hiring_interview_panel, public.hiring_scorecards, public.hiring_private_notes
  from anon, authenticated, public;

-- ═══ 2. Helpers (internal) ══════════════════════════════════════

-- Is the signed-in caller an active member of this round's panel?
create or replace function public.hiring_on_panel(p_interview_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.hiring_interview_panel p
                   join public.users u on u.id = p.user_id
                  where p.interview_id = p_interview_id and p.user_id = auth.uid()
                    and u.is_active and not coalesce(u.is_deleted, false));
$$;
revoke all on function public.hiring_on_panel(uuid) from public, anon, authenticated;

-- The cards of one round as p_viewer may see them: a panel member who has not submitted sees none of the others'.
create or replace function public.hiring_cards(p_interview_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when exists (select 1 from public.hiring_interview_panel p where p.interview_id = p_interview_id and p.user_id = p_viewer)
         and not exists (select 1 from public.hiring_scorecards s where s.interview_id = p_interview_id and s.interviewer_id = p_viewer)
      then '[]'::jsonb
    else coalesce((select jsonb_agg(jsonb_build_object(
             'interviewer_id', s.interviewer_id, 'interviewer_name', u.full_name, 'skill', s.skill,
             'experience', s.experience, 'communication', s.communication, 'attitude', s.attitude,
             'stability', s.stability, 'salary_fit', s.salary_fit, 'decision', s.decision, 'remarks', s.remarks,
             'submitted_at', s.submitted_at, 'updated_at', s.updated_at) order by s.submitted_at)
           from public.hiring_scorecards s left join public.users u on u.id = s.interviewer_id
          where s.interview_id = p_interview_id), '[]'::jsonb)
  end;
$$;
revoke all on function public.hiring_cards(uuid, uuid) from public, anon, authenticated;

-- One round as the screens read it (for p_viewer): the round, its opening, the panel with who has submitted, the
-- viewer's own card and the cards they may see.
create or replace function public.hiring_interview_json(i public.hiring_interviews, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', i.id, 'interview_no', i.interview_no, 'candidate_id', i.candidate_id, 'round', i.round,
    'scheduled_at', i.scheduled_at, 'place', i.place, 'place_detail', i.place_detail, 'notes', i.notes,
    'status', i.status, 'created_at', i.created_at,
    'opening', (select jsonb_build_object('id', o.id, 'opening_no', o.opening_no, 'title', o.title, 'role_name', r.name,
                                          'must_haves', to_jsonb(o.must_haves), 'salary_min', o.salary_min,
                                          'salary_max', o.salary_max)
                  from public.hiring_openings o join public.hiring_roles r on r.id = o.role_id where o.id = i.opening_id),
    'panel', coalesce((select jsonb_agg(jsonb_build_object(
                'id', u.id, 'full_name', u.full_name,
                'submitted', exists (select 1 from public.hiring_scorecards s where s.interview_id = i.id and s.interviewer_id = u.id))
              order by u.full_name)
              from public.hiring_interview_panel p join public.users u on u.id = p.user_id where p.interview_id = i.id), '[]'::jsonb),
    'my_card', (select to_jsonb(s) - 'id' - 'interview_id' from public.hiring_scorecards s
                 where s.interview_id = i.id and s.interviewer_id = p_viewer),
    'on_panel', exists (select 1 from public.hiring_interview_panel p where p.interview_id = i.id and p.user_id = p_viewer),
    'cards', public.hiring_cards(i.id, p_viewer));
$$;
revoke all on function public.hiring_interview_json(public.hiring_interviews, uuid) from public, anon, authenticated;

-- A resume may also be opened by a panel member of a live round with that candidate.
create or replace function public.hiring_file_can_read(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and exists (select 1 from public.hiring_candidates c where c.id = public.hiring_file_candidate(p_name))
     and (public.hiring_can('view')
          or exists (select 1 from public.hiring_interviews i
                      where i.candidate_id = public.hiring_file_candidate(p_name) and i.status <> 'cancelled'
                        and public.hiring_on_panel(i.id)));
$$;
revoke all on function public.hiring_file_can_read(text) from public, anon;
grant execute on function public.hiring_file_can_read(text) to authenticated;

-- ═══ 3. Booking ═══════════════════════════════════════════════

-- Active staff to choose interviewers from.
create or replace function public.hiring_people()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.hiring_require('edit');
  return coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
                     from public.users u where u.is_active and not coalesce(u.is_deleted, false)), '[]'::jsonb);
end;
$$;
revoke all on function public.hiring_people() from public, anon;
grant execute on function public.hiring_people() to authenticated;

-- Book (p_id null) or change a round. p: candidate_id (booking only), opening_id (optional; must exist and not be
-- closed when booking), round, scheduled_at (a time with its zone), place, place_detail, notes, panel (1-5 user ids).
-- Every field is replaced on a change. Returns {id, interview_no}.
create or replace function public.save_hiring_interview(p_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_old    public.hiring_interviews;
  v_row    public.hiring_interviews;
  v_cand   public.hiring_candidates;
  v_open   uuid;
  v_round  text := nullif(btrim(coalesce(p ->> 'round', '')), '');
  v_place  text := nullif(btrim(coalesce(p ->> 'place', '')), '');
  v_when   timestamptz;
  v_panel  uuid[];
begin
  perform public.hiring_require('edit');
  if p_id is not null then
    select * into v_old from public.hiring_interviews where id = p_id for update;
    if not found then
      raise exception 'HIRING_NOT_FOUND: that interview does not exist' using errcode = 'P0002';
    end if;
  end if;
  begin
    v_when := (p ->> 'scheduled_at')::timestamptz;
    v_open := nullif(btrim(coalesce(p ->> 'opening_id', '')), '')::uuid;
    select coalesce(array_agg(distinct x::uuid), '{}') into v_panel
      from jsonb_array_elements_text(coalesce(p -> 'panel', '[]'::jsonb)) x;
  exception when others then
    raise exception 'HIRING_INVALID: the time, opening or interviewers are not valid' using errcode = '22023';
  end;
  if v_round is null or v_round not in ('phone_round','first_meeting','trade_test','design_task','owner_round') then
    raise exception 'HIRING_INVALID: choose the round' using errcode = '22023';
  end if;
  if v_place is null or v_place not in ('office','factory','video','phone') then
    raise exception 'HIRING_INVALID: choose where the interview is' using errcode = '22023';
  end if;
  if v_when is null then
    raise exception 'HIRING_INVALID: choose the date and time' using errcode = '22023';
  end if;
  if cardinality(v_panel) not between 1 and 5 then
    raise exception 'HIRING_INVALID: choose one to five interviewers' using errcode = '22023';
  end if;
  if (select count(*) from public.users u where u.id = any(v_panel) and u.is_active and not coalesce(u.is_deleted, false))
     <> cardinality(v_panel) then
    raise exception 'HIRING_INVALID: an interviewer is not active staff' using errcode = '22023';
  end if;
  if v_open is not null and not exists (select 1 from public.hiring_openings o
                                         where o.id = v_open and (o.status <> 'closed' or v_open = v_old.opening_id)) then
    raise exception 'HIRING_INVALID: that opening does not exist or is closed' using errcode = '22023';
  end if;

  if p_id is null then
    select * into v_cand from public.hiring_candidates
     where id = nullif(btrim(coalesce(p ->> 'candidate_id', '')), '')::uuid for update;
    if not found then
      raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
    end if;
    insert into public.hiring_interviews (candidate_id, opening_id, round, scheduled_at, place, place_detail, notes, created_by)
    values (v_cand.id, v_open, v_round, v_when, v_place, public.hiring_txt(p, 'place_detail', 200, 'The address or link'),
            public.hiring_txt(p, 'notes', 500, 'Notes'), v_uid)
    returning * into v_row;
    perform public.hiring_event(v_cand.id, 'interview',
      jsonb_build_object('action', 'booked', 'interview_no', v_row.interview_no, 'round', v_round, 'at', v_when), v_uid);
    if v_cand.stage in ('new','screening','shortlisted') then
      update public.hiring_candidates
         set stage = 'interview', stage_reason = null, stage_note = null, stage_changed_at = now(),
             stage_changed_by = v_uid, updated_by = v_uid
       where id = v_cand.id;
      perform public.hiring_event(v_cand.id, 'stage',
        jsonb_build_object('from', v_cand.stage, 'to', 'interview', 'reason', null, 'note', 'Interview booked'), v_uid);
    end if;
  else
    update public.hiring_interviews set
      opening_id = v_open, round = v_round, scheduled_at = v_when, place = v_place,
      place_detail = public.hiring_txt(p, 'place_detail', 200, 'The address or link'),
      notes = public.hiring_txt(p, 'notes', 500, 'Notes'), updated_by = v_uid
    where id = p_id
    returning * into v_row;
    perform public.hiring_event(v_row.candidate_id, 'interview',
      jsonb_build_object('action', case when v_old.scheduled_at is distinct from v_when then 'moved' else 'changed' end,
                         'interview_no', v_row.interview_no, 'round', v_round, 'at', v_when), v_uid);
    delete from public.hiring_interview_panel where interview_id = p_id and user_id <> all(v_panel);
  end if;
  insert into public.hiring_interview_panel (interview_id, user_id)
  select v_row.id, x from unnest(v_panel) x
  on conflict do nothing;
  return jsonb_build_object('id', v_row.id, 'interview_no', v_row.interview_no);
end;
$$;
revoke all on function public.save_hiring_interview(uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_interview(uuid, jsonb) to authenticated;

-- Mark a round: done (they came), no_show, cancelled, or back to booked.
create or replace function public.set_hiring_interview_status(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.hiring_interviews;
begin
  perform public.hiring_require('edit');
  if p_status is null or p_status not in ('booked','done','no_show','cancelled') then
    raise exception 'HIRING_INVALID: that is not an interview result' using errcode = '22023';
  end if;
  select * into v_row from public.hiring_interviews where id = p_id for update;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that interview does not exist' using errcode = 'P0002';
  end if;
  if v_row.status = p_status then
    return jsonb_build_object('status', 'unchanged');
  end if;
  update public.hiring_interviews set status = p_status, updated_by = v_uid where id = p_id;
  perform public.hiring_event(v_row.candidate_id, 'interview',
    jsonb_build_object('action', p_status, 'interview_no', v_row.interview_no, 'round', v_row.round), v_uid);
  return jsonb_build_object('status', 'saved');
end;
$$;
revoke all on function public.set_hiring_interview_status(uuid, text) from public, anon;
grant execute on function public.set_hiring_interview_status(uuid, text) to authenticated;

-- ═══ 4. Scorecards and private remarks ════════════════════════════════

-- A panel member fills (or corrects) their own card for a round that is not cancelled. No Hiring access is needed.
-- p: skill, experience, communication, attitude, stability (1-5 each), salary_fit, decision, remarks.
create or replace function public.save_hiring_scorecard(p_interview_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_row  public.hiring_interviews;
  v_fit  text := nullif(btrim(coalesce(p ->> 'salary_fit', '')), '');
  v_dec  text := nullif(btrim(coalesce(p ->> 'decision', '')), '');
  v_pts  smallint[];
  v_new  boolean;
begin
  select * into v_row from public.hiring_interviews where id = p_interview_id;
  if not found or v_uid is null or not public.hiring_on_panel(p_interview_id) then
    raise exception 'HIRING_FORBIDDEN: only an interviewer on this round can fill its card' using errcode = '42501';
  end if;
  if v_row.status = 'cancelled' then
    raise exception 'HIRING_INVALID: this interview was cancelled' using errcode = '22023';
  end if;
  begin
    v_pts := array[(p ->> 'skill')::smallint, (p ->> 'experience')::smallint, (p ->> 'communication')::smallint,
                   (p ->> 'attitude')::smallint, (p ->> 'stability')::smallint];
  exception when others then
    raise exception 'HIRING_INVALID: score every point from 1 to 5' using errcode = '22023';
  end;
  if exists (select 1 from unnest(v_pts) x where x is null or x not between 1 and 5) then
    raise exception 'HIRING_INVALID: score every point from 1 to 5' using errcode = '22023';
  end if;
  if v_fit is null or v_fit not in ('within','a_little_above','too_high') then
    raise exception 'HIRING_INVALID: choose the salary fit' using errcode = '22023';
  end if;
  if v_dec is null or v_dec not in ('strong_yes','yes','maybe','no') then
    raise exception 'HIRING_INVALID: choose a decision' using errcode = '22023';
  end if;
  v_new := not exists (select 1 from public.hiring_scorecards where interview_id = p_interview_id and interviewer_id = v_uid);
  insert into public.hiring_scorecards (interview_id, interviewer_id, skill, experience, communication, attitude, stability,
                                        salary_fit, decision, remarks)
  values (p_interview_id, v_uid, v_pts[1], v_pts[2], v_pts[3], v_pts[4], v_pts[5], v_fit, v_dec,
          public.hiring_txt(p, 'remarks', 2000, 'Remarks'))
  on conflict (interview_id, interviewer_id) do update set
    skill = excluded.skill, experience = excluded.experience, communication = excluded.communication,
    attitude = excluded.attitude, stability = excluded.stability, salary_fit = excluded.salary_fit,
    decision = excluded.decision, remarks = excluded.remarks, updated_at = now();
  if v_new then
    -- The history says a card came in; the scores stay on the card.
    perform public.hiring_event(v_row.candidate_id, 'interview',
      jsonb_build_object('action', 'scorecard', 'interview_no', v_row.interview_no, 'round', v_row.round), v_uid);
  end if;
  return jsonb_build_object('status', case when v_new then 'submitted' else 'updated' end);
end;
$$;
revoke all on function public.save_hiring_scorecard(uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_scorecard(uuid, jsonb) to authenticated;

-- Your own remark on a candidate, readable by you alone (empty removes it). Not in the history.
create or replace function public.save_hiring_private_note(p_candidate_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  perform public.hiring_require('view');
  if not exists (select 1 from public.hiring_candidates where id = p_candidate_id) then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  if length(v_body) > 4000 then
    raise exception 'HIRING_INVALID: the remark can be at most 4000 characters' using errcode = '22023';
  end if;
  if v_body is null then
    delete from public.hiring_private_notes where candidate_id = p_candidate_id and author_id = v_uid;
    return jsonb_build_object('status', 'removed');
  end if;
  insert into public.hiring_private_notes (candidate_id, author_id, body) values (p_candidate_id, v_uid, v_body)
  on conflict (candidate_id, author_id) do update set body = excluded.body, updated_at = now();
  return jsonb_build_object('status', 'saved');
end;
$$;
revoke all on function public.save_hiring_private_note(uuid, text) from public, anon;
grant execute on function public.save_hiring_private_note(uuid, text) to authenticated;

-- ═══ 5. Reads ════════════════════════════════════════════════

-- The rounds the caller sits on (any signed-in person; no Hiring access needed), latest first, cancelled left out.
create or replace function public.my_hiring_interviews()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'HIRING_FORBIDDEN: sign in first' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id, 'interview_no', i.interview_no, 'round', i.round, 'scheduled_at', i.scheduled_at,
             'place', i.place, 'place_detail', i.place_detail, 'status', i.status,
             'candidate_name', c.full_name,
             'submitted', exists (select 1 from public.hiring_scorecards s where s.interview_id = i.id and s.interviewer_id = v_uid))
           order by i.scheduled_at desc)
      from public.hiring_interviews i
      join public.hiring_interview_panel p on p.interview_id = i.id and p.user_id = v_uid
      join public.hiring_candidates c on c.id = i.candidate_id
     where i.status <> 'cancelled' and public.hiring_on_panel(i.id)), '[]'::jsonb);
end;
$$;
revoke all on function public.my_hiring_interviews() from public, anon;
grant execute on function public.my_hiring_interviews() to authenticated;

-- One round with what its reader may see of the candidate: a Hiring Viewer, or a panel member of a live round.
create or replace function public.get_hiring_interview(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_i   public.hiring_interviews;
  v_c   public.hiring_candidates;
begin
  select * into v_i from public.hiring_interviews where id = p_id;
  if v_uid is null or not found
     or not (public.hiring_can('view') or (v_i.status <> 'cancelled' and public.hiring_on_panel(p_id))) then
    raise exception 'HIRING_FORBIDDEN: this interview is not yours to open' using errcode = '42501';
  end if;
  select * into v_c from public.hiring_candidates where id = v_i.candidate_id;
  return public.hiring_interview_json(v_i, v_uid) || jsonb_build_object(
    'can_manage', public.hiring_can('edit'),
    'candidate', jsonb_build_object(
      'id', v_c.id, 'candidate_no', v_c.candidate_no, 'full_name', v_c.full_name, 'phone', v_c.phone_e164,
      'city', v_c.city, 'current_company', v_c.current_company, 'current_job_title', v_c.current_job_title,
      'total_experience_years', v_c.total_experience_years, 'furniture_experience_years', v_c.furniture_experience_years,
      'expected_salary', v_c.expected_salary, 'notice_period', v_c.notice_period, 'skills', to_jsonb(v_c.skills),
      'summary', v_c.summary, 'will_relocate', v_c.will_relocate, 'leaving_reason', v_c.leaving_reason, 'stage', v_c.stage),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'file_name', f.file_name,
                                                           'mime_type', f.mime_type, 'size_bytes', f.size_bytes, 'kind', f.kind)
                                        order by f.created_at)
                         from public.hiring_candidate_files f where f.candidate_id = v_c.id), '[]'::jsonb));
end;
$$;
revoke all on function public.get_hiring_interview(uuid) from public, anon;
grant execute on function public.get_hiring_interview(uuid) to authenticated;

-- Every round of one candidate (newest first) and the caller's own private remark. Hiring Viewers only.
create or replace function public.hiring_candidate_interviews(p_candidate_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  perform public.hiring_require('view');
  return jsonb_build_object(
    'interviews', coalesce((select jsonb_agg(public.hiring_interview_json(i, v_uid) order by i.scheduled_at desc)
                              from public.hiring_interviews i where i.candidate_id = p_candidate_id), '[]'::jsonb),
    'my_note', (select jsonb_build_object('body', n.body, 'updated_at', n.updated_at)
                  from public.hiring_private_notes n where n.candidate_id = p_candidate_id and n.author_id = v_uid));
end;
$$;
revoke all on function public.hiring_candidate_interviews(uuid) from public, anon;
grant execute on function public.hiring_candidate_interviews(uuid) to authenticated;

-- Rounds that happened more than 24 hours ago (done, or still booked) with a panel member's card missing.
create or replace function public.hiring_overdue_scorecards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.hiring_require('view');
  return coalesce((
    select jsonb_agg(x order by x ->> 'scheduled_at') from (
      select jsonb_build_object('id', i.id, 'interview_no', i.interview_no, 'round', i.round, 'scheduled_at', i.scheduled_at,
               'candidate_id', c.id, 'candidate_name', c.full_name,
               'missing', (select jsonb_agg(u.full_name order by u.full_name)
                             from public.hiring_interview_panel p join public.users u on u.id = p.user_id
                            where p.interview_id = i.id
                              and not exists (select 1 from public.hiring_scorecards s
                                               where s.interview_id = i.id and s.interviewer_id = p.user_id))) as x
        from public.hiring_interviews i join public.hiring_candidates c on c.id = i.candidate_id
       where i.status in ('booked','done') and i.scheduled_at < now() - interval '24 hours'
         and exists (select 1 from public.hiring_interview_panel p where p.interview_id = i.id
                       and not exists (select 1 from public.hiring_scorecards s
                                        where s.interview_id = i.id and s.interviewer_id = p.user_id))) q), '[]'::jsonb);
end;
$$;
revoke all on function public.hiring_overdue_scorecards() from public, anon;
grant execute on function public.hiring_overdue_scorecards() to authenticated;

-- ═══ 6. Self-check (executed by the apply) ══════════════════════════════

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.hiring_people()', 'public.save_hiring_interview(uuid,jsonb)', 'public.set_hiring_interview_status(uuid,text)',
    'public.save_hiring_scorecard(uuid,jsonb)', 'public.save_hiring_private_note(uuid,text)', 'public.my_hiring_interviews()',
    'public.get_hiring_interview(uuid)', 'public.hiring_candidate_interviews(uuid)', 'public.hiring_overdue_scorecards()',
    'public.hiring_file_can_read(text)'] loop
    if has_function_privilege('anon', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: anon can execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: authenticated cannot execute %', v_fn;
    end if;
  end loop;
  foreach v_fn in array array['public.hiring_on_panel(uuid)', 'public.hiring_cards(uuid,uuid)',
                              'public.hiring_interview_json(public.hiring_interviews,uuid)'] loop
    if has_function_privilege('authenticated', to_regprocedure(v_fn), 'EXECUTE')
       or has_function_privilege('anon', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: % must be internal', v_fn;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.hiring_scorecards', 'SELECT')
     or has_table_privilege('authenticated', 'public.hiring_private_notes', 'SELECT')
     or has_table_privilege('authenticated', 'public.hiring_interviews', 'SELECT')
     or has_table_privilege('authenticated', 'public.hiring_interview_panel', 'SELECT') then
    raise exception 'HIRING_RLS: interviews, panels, scorecards and private notes must be closed to the browser';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname like 'hiring\_%' and c.relkind = 'r' and not c.relrowsecurity) then
    raise exception 'HIRING_RLS: every hiring table must have row level security on';
  end if;
end $$;
