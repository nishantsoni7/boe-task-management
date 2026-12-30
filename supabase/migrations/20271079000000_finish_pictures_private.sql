-- The shade photos stop being public (owner, 27 Dec 2026): the app now serves small watermarked pictures through its own routes,
-- which read the photo with the service role. APPLY ONLY AFTER the code that does so is live, or the pictures vanish.
-- One flag on one storage bucket; no file and no row of BOE's own tables changes.
-- ROLLBACK: update storage.buckets set public = true where id = 'finish-standards';

update storage.buckets set public = false where id = 'finish-standards';

do $check$
begin
  if exists (select 1 from storage.buckets where id = 'finish-standards' and public) then
    raise exception 'ASSERT: bucket finish-standards must be private';
  end if;
end $check$;
