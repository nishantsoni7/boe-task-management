-- Pricing: the automatic photo reading never ran (found 2 Jan 2027; live since 31 Dec 2026).
-- The live API loads `safeupdate`, which refuses an UPDATE without a WHERE ("UPDATE requires a WHERE clause"), inside a
-- function too. Four statements on the one-row table pricing_photo_auto (20271100000000) had none, so every call of the job,
-- and the button on Price learning, failed. The rehearsal ran as postgres, which does not load it.
-- The four functions of 20271100000000 are re-created with `where only_row` and nothing else changed. No row changes, so no
-- backup is needed. Rollback: run the same four functions from 20271100000000.

begin;

create or replace function public.pricing_photo_auto_row()
returns public.pricing_photo_auto language sql volatile security definer set search_path = public, pg_temp
as $$
  update public.pricing_photo_auto a set
    day_spent = case when a.day = t.today then a.day_spent else 0 end,
    month_spent = case when date_trunc('month', a.day) = date_trunc('month', t.today) then a.month_spent else 0 end,
    day = t.today
  from (select (now() at time zone 'Asia/Kolkata')::date as today) t
  where a.only_row
  returning a.*
$$;
revoke all on function public.pricing_photo_auto_row() from public, anon, authenticated;

create or replace function public.pricing_photo_spend(p_inr numeric)
returns numeric language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  a public.pricing_photo_auto := public.pricing_photo_auto_row();
begin
  update public.pricing_photo_auto set day_spent = day_spent + greatest(coalesce(p_inr, 0), 0), month_spent = month_spent + greatest(coalesce(p_inr, 0), 0)
  where only_row returning * into a;
  return least(100 - a.day_spent, 3000 - a.month_spent);
end $$;
revoke all on function public.pricing_photo_spend(numeric) from public, anon, authenticated;
grant execute on function public.pricing_photo_spend(numeric) to service_role;

create or replace function public.pricing_photo_auto_claim(p_limit int)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  a public.pricing_photo_auto := public.pricing_photo_auto_row(); -- locked: one run at a time
  room int;
  got jsonb;
begin
  -- The same file again (a repeated product, a picture copied to another quotation): its facts are known.
  with photo as (
    select s.image_key, s.label, (o.metadata->>'eTag') || '/' || (o.metadata->>'size') as file
    from public.pricing_photo_sources() s
    join storage.objects o on o.bucket_id = split_part(s.image_key, '/', 1) and o.name = substr(s.image_key, strpos(s.image_key, '/') + 1)
  )
  insert into public.pricing_photo_facts (image_key, label, facts, model)
  select distinct on (p.image_key) p.image_key, left(nullif(btrim(coalesce(p.label, '')), ''), 160), f.facts, f.model
  from photo p join photo r on r.file = p.file and r.image_key <> p.image_key
  join public.pricing_photo_facts f on f.image_key = r.image_key
  where char_length(p.image_key) <= 400 and not exists (select 1 from public.pricing_photo_facts x where x.image_key = p.image_key)
  order by p.image_key, f.corrected desc, f.read_at desc
  on conflict (image_key) do nothing;

  -- One rupee is kept aside for each photo; a reading costs a few paise, so a limit is never passed.
  room := case when a.paused_until > now() then 0
    else least(greatest(coalesce(p_limit, 0), 0), 20, floor(least(100 - a.day_spent, 3000 - a.month_spent))) end;
  if room > 0 then
    with learned as (
      select 'quotation-images/' || l.image_path as image_key
      from public.quotation_lines l join public.quotations q on q.id = l.quotation_id
      where l.image_path is not null and l.unit_price > 0
        and (q.status in ('sent', 'negotiating', 'confirmed', 'lost') or public.pricing_quotation_answered(q.id))
    ), waiting as (
      select s.image_key, left(nullif(btrim(coalesce(s.label, '')), ''), 160) as label, coalesce(t.tries, 0) as tries,
        (s.source = 'quotation' and s.image_key not in (select image_key from learned)) as later,
        coalesce((o.metadata->>'eTag') || '/' || (o.metadata->>'size'), s.image_key) as file
      from public.pricing_photo_sources() s
      left join storage.objects o on o.bucket_id = split_part(s.image_key, '/', 1) and o.name = substr(s.image_key, strpos(s.image_key, '/') + 1)
      left join public.pricing_photo_tries t on t.image_key = s.image_key
      where not exists (select 1 from public.pricing_photo_facts f where f.image_key = s.image_key)
        and char_length(s.image_key) <= 400
        and (t.image_key is null or (t.tries < 3 and t.last_try_at < now() - interval '15 minutes'))
    ), next as ( -- of the same file, one; the next claim copies it to the others
      select w.image_key, w.label from (select *, row_number() over (partition by file order by later, tries, image_key) as nth from waiting) w
      where w.nth = 1 order by w.later, w.tries, w.image_key limit room
    ), counted as (
      insert into public.pricing_photo_tries as t (image_key, label, tries) select n.image_key, n.label, 1 from next n
      on conflict (image_key) do update set tries = t.tries + 1, last_try_at = now(), label = excluded.label
      returning t.image_key, t.label
    )
    select jsonb_agg(jsonb_build_object('key', image_key, 'label', label)) into got from counted;
  end if;
  update public.pricing_photo_auto set last_run_at = now(),
    pause_reason = case when room > 0 and got is null then null else a.pause_reason end
  where only_row; -- nothing left to read: an old pause is over
  return coalesce(got, '[]'::jsonb);
end $$;
revoke all on function public.pricing_photo_auto_claim(int) from public, anon, authenticated;
grant execute on function public.pricing_photo_auto_claim(int) to service_role;

-- p_results: [{key, facts, model} | {key, error} | {key, service: true}]; p_stop: why the service failed, or null.
create or replace function public.pricing_photo_auto_done(p_results jsonb, p_stop text default null)
returns void language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    if r ? 'facts' then
      begin
        insert into public.pricing_photo_facts (image_key, label, facts, model)
        select t.image_key, t.label, r->'facts', left(r->>'model', 80) from public.pricing_photo_tries t where t.image_key = r->>'key'
        on conflict (image_key) do nothing;
        delete from public.pricing_photo_tries where image_key = r->>'key';
      exception when check_violation or not_null_violation then -- one bad reading does not lose the others
        update public.pricing_photo_tries set error = 'The reading could not be kept.' where image_key = r->>'key';
      end;
    elsif r->'service' = 'true'::jsonb then
      update public.pricing_photo_tries set tries = greatest(tries - 1, 0) where image_key = r->>'key';
    else
      update public.pricing_photo_tries set error = left(coalesce(r->>'error', 'Nothing could be read from this photo.'), 300) where image_key = r->>'key';
    end if;
  end loop;
  update public.pricing_photo_auto set pause_reason = left(nullif(btrim(p_stop), ''), 300),
    paused_until = case when nullif(btrim(p_stop), '') is null then null else now() + interval '1 hour' end
  where only_row;
end $$;
revoke all on function public.pricing_photo_auto_done(jsonb, text) from public, anon, authenticated;
grant execute on function public.pricing_photo_auto_done(jsonb, text) to service_role;

commit;
