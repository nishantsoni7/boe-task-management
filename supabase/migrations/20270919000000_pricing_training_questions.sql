-- Pricing > Training: the list of questions is the admin's (owner, 7 Dec 2026, step B part 1). Step A (20270918000000) asks six
-- fixed questions. Now the admin can switch any of them off, add questions of his own for one kind of product ("for a sofa:
-- how many metres of fabric?"), and a given answer can be asked again.
--
--   pricing_training_questions      one row per question. The six built-in ones (key = the rule: cane, frame, size, wood,
--                                   what, pct) carry only their on/off switch: their words live on the screen. A question
--                                   the admin adds (key own_...) carries its words, the kind of product it is for (null:
--                                   every kind), and how it is answered (a number with a unit, a few words, yes or no).
--   pricing_training_questions_list()        the list, for anyone Pricing is open to (the screen needs it to know what to ask).
--   pricing_training_question_save(text, jsonb)  the admin only. No key: a new question. A built-in key: its switch only.
--   pricing_training_answer_clear(uuid, text)    forgets one answer, so the question is asked again. Nothing on the case moves:
--                                   a size or a wood an answer filled in stays on the product and is changed there.
--
-- No existing row or price is changed by this migration: it adds one table with six rows and three functions.
--
-- Rollback: drop function public.pricing_training_answer_clear(uuid, text), public.pricing_training_question_save(text, jsonb),
--   public.pricing_training_questions_list(); drop table public.pricing_training_questions;

begin;

create table public.pricing_training_questions (
  key text primary key check (key ~ '^[a-z0-9_]{1,40}$'),
  builtin boolean not null default false,
  family text check (family is null or char_length(family) between 1 and 60),
  ask text check (ask is null or char_length(btrim(ask)) between 3 and 200),
  answer text not null default 'text' check (answer in ('number', 'text', 'yesno')),
  unit text check (unit is null or char_length(unit) <= 20),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id),
  constraint pricing_training_questions_own_has_words check (builtin or ask is not null)
);
alter table public.pricing_training_questions enable row level security;
revoke all on public.pricing_training_questions from public, anon, authenticated;

insert into public.pricing_training_questions (key, builtin)
values ('cane', true), ('frame', true), ('size', true), ('wood', true), ('what', true), ('pct', true);

create or replace function public.pricing_training_questions_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', q.key, 'builtin', q.builtin, 'family', q.family, 'ask', q.ask, 'answer', q.answer,
                                        'unit', q.unit, 'active', q.active) order by q.builtin desc, q.created_at, q.key)
    from public.pricing_training_questions q), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_questions_list() from public, anon;
grant execute on function public.pricing_training_questions_list() to authenticated;

-- p_doc: {"family": "sofa", "ask": "How many metres of fabric?", "answer": "number", "unit": "m", "active": true}.
-- A key that is not sent keeps what the question has. On a built-in question only "active" is read.
create or replace function public.pricing_training_question_save(p_key text, p_doc jsonb)
returns text language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_key text := nullif(btrim(coalesce(p_key, '')), '');
begin
  select * into a from public.pricing_training_actor();
  if not a.p_admin then
    raise exception 'PRICING_TRAINING_FORBIDDEN: only an admin changes the questions' using errcode = '42501';
  end if;
  if jsonb_typeof(p_doc) is distinct from 'object' then
    raise exception 'PRICING_TRAINING_INVALID: nothing to save' using errcode = '22023';
  end if;
  begin
    if v_key is null then
      if (select count(*) from public.pricing_training_questions where not builtin) >= 100 then
        raise exception 'PRICING_TRAINING_INVALID: at most 100 questions of your own. Change or switch off one you have.' using errcode = '22023';
      end if;
      v_key := 'own_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
      insert into public.pricing_training_questions (key, builtin, family, ask, answer, unit, active, updated_by)
      values (v_key, false, nullif(btrim(coalesce(p_doc->>'family', '')), ''), nullif(btrim(coalesce(p_doc->>'ask', '')), ''),
              coalesce(nullif(p_doc->>'answer', ''), 'text'), nullif(btrim(coalesce(p_doc->>'unit', '')), ''),
              coalesce((p_doc->>'active')::boolean, true), a.p_uid);
    else
      perform 1 from public.pricing_training_questions where key = v_key for update;
      if not found then
        raise exception 'PRICING_TRAINING_NOT_FOUND: this question does not exist' using errcode = 'P0002';
      end if;
      update public.pricing_training_questions set
        active = case when p_doc ? 'active' then (p_doc->>'active')::boolean else active end,
        family = case when not builtin and p_doc ? 'family' then nullif(btrim(coalesce(p_doc->>'family', '')), '') else family end,
        ask = case when not builtin and p_doc ? 'ask' then nullif(btrim(coalesce(p_doc->>'ask', '')), '') else ask end,
        answer = case when not builtin and p_doc ? 'answer' then coalesce(nullif(p_doc->>'answer', ''), 'text') else answer end,
        unit = case when not builtin and p_doc ? 'unit' then nullif(btrim(coalesce(p_doc->>'unit', '')), '') else unit end,
        updated_at = now(), updated_by = a.p_uid
      where key = v_key;
    end if;
  exception when check_violation or invalid_text_representation or string_data_right_truncation or not_null_violation then
    raise exception 'PRICING_TRAINING_INVALID: write the question in 3 to 200 characters and choose how it is answered' using errcode = '22023';
  end;
  return v_key;
end $$;
revoke all on function public.pricing_training_question_save(text, jsonb) from public, anon;
grant execute on function public.pricing_training_question_save(text, jsonb) to authenticated;

-- Forgets one answer and nothing else, so the screen asks the question again.
create or replace function public.pricing_training_answer_clear(p_id uuid, p_key text)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_TRAINING_FORBIDDEN: you may not teach cases' using errcode = '42501';
  end if;
  delete from public.pricing_training_answers where case_id = p_id and key = p_key;
end $$;
revoke all on function public.pricing_training_answer_clear(uuid, text) from public, anon;
grant execute on function public.pricing_training_answer_clear(uuid, text) to authenticated;

-- ── self-assertion ──
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.pricing_training_questions'::regclass) then
    raise exception 'pricing_training_questions: row level security must be on';
  end if;
  if has_table_privilege('authenticated', 'public.pricing_training_questions', 'select')
     or has_table_privilege('anon', 'public.pricing_training_questions', 'select') then
    raise exception 'pricing_training_questions: must be closed to the browser';
  end if;
  if (select count(*) from public.pricing_training_questions where builtin and active) <> 6
     or (select count(*) from public.pricing_training_questions) <> 6 then
    raise exception 'pricing_training_questions: must start with the six built-in questions, all on';
  end if;
  if has_function_privilege('anon', 'public.pricing_training_question_save(text, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_answer_clear(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_questions_list()', 'execute') then
    raise exception 'the question functions are for signed-in people only';
  end if;
  if position('p_admin' in pg_get_functiondef('public.pricing_training_question_save(text, jsonb)'::regprocedure)) = 0 then
    raise exception 'pricing_training_question_save: must be the admin''s';
  end if;
end $$;

commit;
