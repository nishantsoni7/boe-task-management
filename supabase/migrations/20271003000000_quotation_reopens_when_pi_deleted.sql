-- Quotations: when the client backs out, deleting the PI reopens its quotation (owner, 2026-12-08, decision 4 of
-- "a lead marked Converted makes its PI draft": "deleting an unsent draft reopens the quotation and asks where the
-- lead goes (Negotiation or Dead)").
--
-- Until now a deleted PI only cleared quotations.pi_submission_id (on delete set null, 20270615000000) and left the
-- quotation Confirmed and locked, which only an administrator could reopen. The salesperson was stuck: the quotation
-- said Confirmed, it had no PI, and Create PI draft was gone.
--
-- WHAT THIS ADDS: one trigger function and one BEFORE DELETE trigger on public.order_submissions. When a PI is
-- deleted, by any path, the Confirmed quotation it was made from goes back to Negotiating, its link is cleared, and
-- the quotation's history records it ("PI draft PID-00318 was deleted"). Where the lead goes is asked by the screen
-- afterwards, with the existing move_sales_lead.
--
-- No table, column, policy or grant changes. No existing row changes when this is applied: it acts only on a later
-- delete. A quotation that is not Confirmed when its PI is deleted is left as it is (only the link clears, as before).
--
-- IT MUST NEVER STOP A DELETION. The delete route removes the PI's files BEFORE the row is deleted
-- (api/orders/submissions/delete/route.ts); a trigger that raised here would leave a PI with its files gone. So the
-- work is wrapped in its own block: any error is reported as a warning and the deletion goes on, with the old
-- behaviour (the link clears, the quotation stays Confirmed).
--
-- Rollback: drop trigger order_submissions_reopen_quotation on public.order_submissions;
--           drop function public.quotation_reopen_when_pi_deleted();

create or replace function public.quotation_reopen_when_pi_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    with reopened as (
      update public.quotations
      set status = 'negotiating', pi_submission_id = null, pi_linked_at = null
      where pi_submission_id = old.id and status = 'confirmed'
      returning id
    )
    insert into public.quotation_events (quotation_id, actor_id, kind, detail)
    select r.id, auth.uid(), 'status',
           jsonb_build_object('from', 'confirmed', 'to', 'negotiating',
                              'note', 'PI draft ' || coalesce(old.draft_reference, '') || ' was deleted, so the quotation is open again',
                              'pi_deleted', old.draft_reference)
    from reopened r;
  exception when others then
    raise warning 'quotation_reopen_when_pi_deleted: the quotation of PI % stays Confirmed: %', old.id, sqlerrm;
  end;
  return old;
end $$;

revoke all on function public.quotation_reopen_when_pi_deleted() from public, anon, authenticated;

drop trigger if exists order_submissions_reopen_quotation on public.order_submissions;
create trigger order_submissions_reopen_quotation
  before delete on public.order_submissions
  for each row execute function public.quotation_reopen_when_pi_deleted();

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'order_submissions_reopen_quotation'
                 and tgrelid = 'public.order_submissions'::regclass and not tgisinternal) then
    raise exception 'QUOTATION_REOPEN: the trigger was not created';
  end if;
  if has_function_privilege('authenticated', 'public.quotation_reopen_when_pi_deleted()', 'EXECUTE')
     or has_function_privilege('anon', 'public.quotation_reopen_when_pi_deleted()', 'EXECUTE') then
    raise exception 'QUOTATION_REOPEN: the trigger function must not be callable by clients';
  end if;
end $$;
