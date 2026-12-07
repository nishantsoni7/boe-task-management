-- Pricing > Training proposes questions, the admin approves (owner, 7 Dec 2026, step B part 2). The screen counts what is usual
-- in the submitted products of one kind ("most chairs have a wood finish row") and proposes a question; this migration is
-- where the admin's decision on each proposal is kept. It also adds two named parts and one standing question.
--
--   pricing_training_lines.part       two more named parts: 'upholstery' and 'cushion' (seat cushion). The check is widened;
--                                     no row is given a part here.
--   pricing_training_questions        two new columns for a decided proposal: rule ('part': ask when a product of the kind
--                                     has no row of that part; 'material': ask when such a row names no material) and part
--                                     (the part or kind of row it is about). Its key is rule_family_part, so one proposal is
--                                     decided once; active = false is a declined one. Keys may now be 80 characters long.
--                                     One new built-in row, 'amount' ("Is this amount right?"), on.
--   pricing_training_questions_list() the same list, with rule and part on each row.
--   pricing_training_question_save(text, jsonb)  the same, plus: a key that does not exist yet, sent with "rule", is the
--                                     admin's decision on a proposal and is inserted. A decided proposal keeps its words:
--                                     only its switch can be changed afterwards.
--
-- No existing row or price is changed by this migration.
--
-- Rollback: restore pricing_training_question_save and pricing_training_questions_list from 20270919000000;
--   delete from public.pricing_training_questions where key = 'amount' or rule is not null;
--   alter table public.pricing_training_questions drop column rule, drop column part;
--   update public.pricing_training_lines set part = null where part in ('upholstery', 'cushion');
--   then put both checks back as 20270917000000 / 20270919000000 wrote them.

begin;

alter table public.pricing_training_lines drop constraint pricing_training_lines_part_check;
alter table public.pricing_training_lines add constraint pricing_training_lines_part_check
  check (part is null or part in ('cane', 'wood_finish', 'metal_finish', 'upholstery', 'cushion', 'none'));

alter table public.pricing_training_questions drop constraint pricing_training_questions_key_check;
alter table public.pricing_training_questions
  add constraint pricing_training_questions_key_check check (key ~ '^[a-z0-9_]{1,80}$'),
  add column rule text check (rule is null or rule in ('part', 'material')),
  add column part text check (part is null or part ~ '^[a-z_]{1,40}$'),
  add constraint pricing_training_questions_rule_whole check (rule is null or (not builtin and family is not null and part is not null));

insert into public.pricing_training_questions (key, builtin) values ('amount', true);

create or replace function public.pricing_training_questions_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', q.key, 'builtin', q.builtin, 'family', q.family, 'ask', q.ask, 'answer', q.answer,
                                        'unit', q.unit, 'active', q.active, 'rule', q.rule, 'part', q.part)
                     order by q.builtin desc, q.created_at, q.key)
    from public.pricing_training_questions q), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_questions_list() from public, anon;
grant execute on function public.pricing_training_questions_list() to authenticated;

-- p_doc for a question of the admin's own: {"family": "sofa", "ask": "How many metres of fabric?", "answer": "number", "unit": "m"}.
-- p_doc for a decision on a proposal, with p_key = rule_family_part:
--   {"rule": "part", "family": "chair", "part": "wood_finish", "ask": "Ask where ...", "active": true}.
-- A key that is not sent keeps what the question has. On a built-in question and on a decided proposal only "active" is read.
create or replace function public.pricing_training_question_save(p_key text, p_doc jsonb)
returns text language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_key text := nullif(btrim(coalesce(p_key, '')), '');
  v_rule text; v_family text; v_part text;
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
      if (select count(*) from public.pricing_training_questions where not builtin and rule is null) >= 100 then
        raise exception 'PRICING_TRAINING_INVALID: at most 100 questions of your own. Change or switch off one you have.' using errcode = '22023';
      end if;
      v_key := 'own_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
      insert into public.pricing_training_questions (key, builtin, family, ask, answer, unit, active, updated_by)
      values (v_key, false, nullif(btrim(coalesce(p_doc->>'family', '')), ''), nullif(btrim(coalesce(p_doc->>'ask', '')), ''),
              coalesce(nullif(p_doc->>'answer', ''), 'text'), nullif(btrim(coalesce(p_doc->>'unit', '')), ''),
              coalesce((p_doc->>'active')::boolean, true), a.p_uid);
    else
      perform 1 from public.pricing_training_questions where key = v_key for update;
      if not found and p_doc ? 'rule' then
        v_rule := p_doc->>'rule';
        v_family := nullif(btrim(coalesce(p_doc->>'family', '')), '');
        v_part := nullif(btrim(coalesce(p_doc->>'part', '')), '');
        if v_rule is null or v_rule not in ('part', 'material') or v_family is null or v_part is null
           or v_key is distinct from v_rule || '_' || v_family || '_' || v_part then
          raise exception 'PRICING_TRAINING_INVALID: this proposal cannot be saved. Reload the page and try again.' using errcode = '22023';
        end if;
        insert into public.pricing_training_questions (key, builtin, family, ask, active, updated_by, rule, part)
        values (v_key, false, v_family, nullif(btrim(coalesce(p_doc->>'ask', '')), ''), coalesce((p_doc->>'active')::boolean, true), a.p_uid, v_rule, v_part);
      elsif not found then
        raise exception 'PRICING_TRAINING_NOT_FOUND: this question does not exist' using errcode = 'P0002';
      else
        update public.pricing_training_questions set
          active = case when p_doc ? 'active' then (p_doc->>'active')::boolean else active end,
          family = case when not builtin and rule is null and p_doc ? 'family' then nullif(btrim(coalesce(p_doc->>'family', '')), '') else family end,
          ask = case when not builtin and rule is null and p_doc ? 'ask' then nullif(btrim(coalesce(p_doc->>'ask', '')), '') else ask end,
          answer = case when not builtin and rule is null and p_doc ? 'answer' then coalesce(nullif(p_doc->>'answer', ''), 'text') else answer end,
          unit = case when not builtin and rule is null and p_doc ? 'unit' then nullif(btrim(coalesce(p_doc->>'unit', '')), '') else unit end,
          updated_at = now(), updated_by = a.p_uid
        where key = v_key;
      end if;
    end if;
  exception when check_violation or invalid_text_representation or string_data_right_truncation or not_null_violation then
    raise exception 'PRICING_TRAINING_INVALID: write the question in 3 to 200 characters and choose how it is answered' using errcode = '22023';
  end;
  return v_key;
end $$;
revoke all on function public.pricing_training_question_save(text, jsonb) from public, anon;
grant execute on function public.pricing_training_question_save(text, jsonb) to authenticated;

-- ── self-assertion ──
do $$
declare d text := pg_get_constraintdef((select oid from pg_constraint where conname = 'pricing_training_lines_part_check'));
begin
  if position('upholstery' in d) = 0 or position('cushion' in d) = 0 or position('metal_finish' in d) = 0 then
    raise exception 'pricing_training_lines.part: must allow upholstery and cushion beside the old parts';
  end if;
  if not exists (select 1 from public.pricing_training_questions where key = 'amount' and builtin and active) then
    raise exception 'pricing_training_questions: the amount question is missing';
  end if;
  if (select count(*) from public.pricing_training_questions where rule is not null) <> 0 then
    raise exception 'no proposal may be decided by this migration';
  end if;
  if position('''rule''' in pg_get_functiondef('public.pricing_training_questions_list()'::regprocedure)) = 0 then
    raise exception 'pricing_training_questions_list: must carry rule and part';
  end if;
  if position('p_admin' in pg_get_functiondef('public.pricing_training_question_save(text, jsonb)'::regprocedure)) = 0 then
    raise exception 'pricing_training_question_save: must be the admin''s';
  end if;
  if has_function_privilege('anon', 'public.pricing_training_question_save(text, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_questions_list()', 'execute')
     or has_table_privilege('authenticated', 'public.pricing_training_questions', 'select') then
    raise exception 'the questions stay closed to the browser and to people who are not signed in';
  end if;
end $$;

commit;
