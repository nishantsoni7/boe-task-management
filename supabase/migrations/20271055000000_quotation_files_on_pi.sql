-- The files of a quotation, seen from the PI and the Order made from it (owner, 23 Dec 2026): drawings of each product and the
-- documents of the whole quotation. Read live from the linked quotation; nothing is copied and no table or row changes.
--
-- WHO: whoever may already open that PI or its Order (can_view_order_submission_fabric_finish, "anyone on the Order"), to read only.
-- Optional products are left out: they are not on the PI. Nothing here reaches the client's PDF or Excel.
-- ROLLBACK: drop policy "quotation_files_select_on_pi" on storage.objects; drop function public.quotation_file_on_pi(text);
-- drop function public.quotation_files_for_pi(uuid).

do $dep$
begin
  if to_regprocedure('public.can_view_order_submission_fabric_finish(uuid)') is null then
    raise exception 'DEPENDENCY MISSING: public.can_view_order_submission_fabric_finish(uuid)';
  end if;
  if to_regclass('public.quotation_documents') is null then
    raise exception 'DEPENDENCY MISSING: public.quotation_documents (20271054000000)';
  end if;
end $dep$;

-- Null when the caller may not open the PI, or it came from no quotation. Every product is named, with or without files, as the PI
-- workbook names it ("Room · Product"), so the screen can tell when a name fits exactly one product.
create function public.quotation_files_for_pi(p_submission_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('path', d.path, 'name', d.name, 'size', d.size) order by d.added_at, d.id)
        from public.quotation_documents d where d.quotation_id = q.id), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('name', coalesce(a.name || ' · ', '') || btrim(l.name), 'files', l.files) order by l.position, l.id)
        from public.quotation_lines l left join public.quotation_areas a on a.id = l.area_id
       where l.quotation_id = q.id and not l.is_optional), '[]'::jsonb))
    from public.quotations q
   where q.pi_submission_id = p_submission_id
     and public.can_view_order_submission_fabric_finish(p_submission_id)
$$;
revoke all on function public.quotation_files_for_pi(uuid) from public, anon;
grant execute on function public.quotation_files_for_pi(uuid) to authenticated;

-- May the caller open this one file through a PI or an Order?
-- shortcut: reads every line that has files, on each file opened; give files a table of their own if that grows to many thousands.
create function public.quotation_file_on_pi(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.quotations q
     where q.pi_submission_id is not null
       and (exists (select 1 from public.quotation_documents d where d.quotation_id = q.id and d.path = p_path)
         or exists (select 1 from public.quotation_lines l where l.quotation_id = q.id and not l.is_optional
                     and l.files @> jsonb_build_array(jsonb_build_object('path', p_path))))
       and public.can_view_order_submission_fabric_finish(q.pi_submission_id))
$$;
revoke all on function public.quotation_file_on_pi(text) from public, anon;
grant execute on function public.quotation_file_on_pi(text) to authenticated;

create policy "quotation_files_select_on_pi" on storage.objects for select to authenticated
  using (bucket_id = 'quotation-files' and public.quotation_file_on_pi(storage.objects.name));
