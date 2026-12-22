-- Signed-in people can no longer delete files from 'quotation-images' themselves (owner, 22 Dec 2026).
-- The policy quotation_images_delete (20270614000000) meant "your own upload that no line names", but its check compared
-- l.image_path = l.name (the line's product name, never a path), and it reads quotation_lines, which signed-in people have no grant on,
-- so every browser delete failed with "permission denied": it blocked everything by accident, not by its rule. The app never deletes
-- quotation pictures from the browser; since 20271048000000 the clean-up runs on the server (POST /api/quotations/delete, service role,
-- only files nothing holds).
-- So the policy goes, the same as 'quotation-originals', which never had one. Uploads and reads are unchanged.
-- Rollback (by hand): recreate the policy from 20270614000000 with `l.image_path = objects.name`.

begin;

drop policy if exists quotation_images_delete on storage.objects;

-- Self-check: no delete rule is left for signed-in people on either quotation picture bucket.
do $check$
begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('DELETE', 'ALL')
             and (coalesce(qual, '') like '%quotation-images%' or coalesce(qual, '') like '%quotation-originals%')) then
    raise exception 'QUOTATION_IMAGES_NO_CLIENT_DELETE: a delete rule on a quotation picture bucket is still there';
  end if;
end $check$;

commit;
