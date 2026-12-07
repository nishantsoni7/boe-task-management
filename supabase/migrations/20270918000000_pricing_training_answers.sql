-- Pricing > Training asks what it needs to know (owner, 6 Dec 2026: "it should study each shared pricing ... and ask the right
-- set of questions"). Step A: fixed rules on the screen find what a taught product leaves unsaid (no size, a structure with no
-- wood named, cane typed as one amount, a metal frame not weighed, a row called "Other"), and a person answers in one box.
-- In the 21 cases taught so far 17 have no size, 9 name no wood and 7 price cane as one amount.
--
--   pricing_training_answers        one answer per case and question (key). The value is what the person said, with the
--                                   question as it was asked, or {"skip": true} for "Not needed for this product".
--   pricing_training_answer(uuid, text, jsonb, jsonb)
--                                   keeps an answer. Its last argument may also FILL BLANKS on the case: a size that is
--                                   empty, a row's material that is empty, a row's part. It never touches a status, an
--                                   amount, a quantity, a rate or a calculation, so a submitted case stays submitted and
--                                   no price moves. A value that is already filled is left as it is.
--   pricing_training_parts_review() the same list as 20270917000000 with more on it: each case's size and answers, and
--                                   each row's kind, how it is worked out and its percentage. One read serves both
--                                   "Check the old cases" and the questions.
--
-- No existing row or price is changed by this migration: it adds one empty table and one function and replaces one read.
--
-- Rollback: drop function public.pricing_training_answer(uuid, text, jsonb, jsonb);
--   restore pricing_training_parts_review from 20270917000000; drop table public.pricing_training_answers;

begin;

create table public.pricing_training_answers (
  case_id uuid not null references public.pricing_training_cases(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  value jsonb not null check (jsonb_typeof(value) = 'object' and octet_length(value::text) <= 2000),
  answered_by uuid references public.users(id),
  answered_at timestamptz not null default now(),
  primary key (case_id, key)
);
alter table public.pricing_training_answers enable row level security;
revoke all on public.pricing_training_answers from public, anon, authenticated;

-- ── answer: keep what the person said, and fill blanks only ──
-- p_facts: {"size": {"width_in": 18, "depth_in": 20, "height_in": 34},
--           "rows": [{"position": 3, "element": "Back", "material": "Cane", "part": "cane"}]}
-- A row is found by its position AND its name, so an answer given on a stale screen cannot land on another row.
create or replace function public.pricing_training_answer(p_id uuid, p_key text, p_value jsonb, p_facts jsonb default null)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; r jsonb; n int; v_wrote boolean := false; v_w numeric; v_d numeric; v_h numeric;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_TRAINING_FORBIDDEN: you may not teach cases' using errcode = '42501';
  end if;
  perform 1 from public.pricing_training_cases where id = p_id for update;
  if not found then
    raise exception 'PRICING_TRAINING_NOT_FOUND: this case does not exist' using errcode = 'P0002';
  end if;
  if char_length(btrim(coalesce(p_key, ''))) not between 1 and 200
     or jsonb_typeof(p_value) is distinct from 'object' or octet_length(p_value::text) > 2000 then
    raise exception 'PRICING_TRAINING_INVALID: the answer is too long or empty' using errcode = '22023';
  end if;
  begin
    if jsonb_typeof(p_facts->'size') = 'object' then
      v_w := nullif(p_facts->'size'->>'width_in', '')::numeric;
      v_d := nullif(p_facts->'size'->>'depth_in', '')::numeric;
      v_h := nullif(p_facts->'size'->>'height_in', '')::numeric;
      update public.pricing_training_cases
        set width_in = coalesce(width_in, v_w), depth_in = coalesce(depth_in, v_d), height_in = coalesce(height_in, v_h)
        where id = p_id and ((width_in is null and v_w is not null) or (depth_in is null and v_d is not null) or (height_in is null and v_h is not null));
      if found then v_wrote := true; end if;
    end if;
    if jsonb_typeof(p_facts->'rows') = 'array' then
      for r in select * from jsonb_array_elements(p_facts->'rows') loop
        update public.pricing_training_lines
          set material = coalesce(material, nullif(btrim(coalesce(r->>'material', '')), '')),
              part = coalesce(nullif(r->>'part', ''), part)
          where case_id = p_id and position = (r->>'position')::int and lower(btrim(element)) = lower(btrim(coalesce(r->>'element', '')));
        get diagnostics n = row_count;
        if n = 0 then
          raise exception 'PRICING_TRAINING_INVALID: this product has changed since the question was asked. Open it again.' using errcode = '22023';
        end if;
        v_wrote := true;
      end loop;
    end if;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or string_data_right_truncation then
    raise exception 'PRICING_TRAINING_INVALID: check the answer (%)', sqlerrm using errcode = '22023';
  end;
  -- An open case page reloads on a new updated_at; without it a later Save from that page would blank what was just filled.
  if v_wrote then
    update public.pricing_training_cases set updated_at = now(), updated_by = a.p_uid where id = p_id;
  end if;
  insert into public.pricing_training_answers (case_id, key, value, answered_by)
  values (p_id, btrim(p_key), p_value, a.p_uid)
  on conflict (case_id, key) do update set value = excluded.value, answered_by = excluded.answered_by, answered_at = now();
end $$;
revoke all on function public.pricing_training_answer(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.pricing_training_answer(uuid, text, jsonb, jsonb) to authenticated;

-- ── the list to check: every case with its size, its answers and its rows ──
create or replace function public.pricing_training_parts_review()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.case_no) from (
      select c.id, c.case_no, c.name, c.status, c.family, c.image_path, c.width_in, c.depth_in, c.height_in,
             coalesce((select jsonb_object_agg(w.key, w.value) from public.pricing_training_answers w where w.case_id = c.id), '{}'::jsonb) as answers,
             coalesce((select jsonb_agg(jsonb_build_object('position', l.position, 'element', l.element, 'material', l.material,
                         'quantity', l.quantity, 'unit', l.unit, 'rate', l.rate, 'amount', l.amount, 'part', l.part,
                         'kind', l.kind, 'calc_type', l.calc->>'type', 'pct', l.calc->>'pct') order by l.position)
                       from public.pricing_training_lines l where l.case_id = c.id), '[]'::jsonb) as lines
      from public.pricing_training_cases c
      order by c.case_no
      limit 500
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_parts_review() from public, anon;
grant execute on function public.pricing_training_parts_review() to authenticated;

-- ── self-assertion ──
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.pricing_training_answers'::regclass) then
    raise exception 'pricing_training_answers: row level security must be on';
  end if;
  if has_table_privilege('authenticated', 'public.pricing_training_answers', 'select')
     or has_table_privilege('anon', 'public.pricing_training_answers', 'select') then
    raise exception 'pricing_training_answers: must be closed to the browser';
  end if;
  if (select count(*) from public.pricing_training_answers) <> 0 then
    raise exception 'pricing_training_answers: must start empty';
  end if;
  if not has_function_privilege('authenticated', 'public.pricing_training_answer(uuid, text, jsonb, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_answer(uuid, text, jsonb, jsonb)', 'execute') then
    raise exception 'pricing_training_answer: signed-in people only';
  end if;
  if position('status' in pg_get_functiondef('public.pricing_training_answer(uuid, text, jsonb, jsonb)'::regprocedure)) <> 0
     or position('amount' in pg_get_functiondef('public.pricing_training_answer(uuid, text, jsonb, jsonb)'::regprocedure)) <> 0 then
    raise exception 'pricing_training_answer: must not touch a status or an amount';
  end if;
  if position('answers' in pg_get_functiondef('public.pricing_training_parts_review()'::regprocedure)) = 0 then
    raise exception 'pricing_training_parts_review: must carry the answers';
  end if;
end $$;

commit;
