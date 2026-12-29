-- 20271088000000: ADD CHANGES TO A REVISED PI THAT STILL WAITS FOR A DECISION
--
-- Owner, 29 Dec 2026: V4 is with Operations, V5 waits for the approver, and the
-- client asks for one more thing. One revision may be open per Order, so Sales
-- had to wait for V5 to be decided. Now Sales adds to V5: the editor opens on
-- V5's own changes and saving records V6, which carries all of them.
--
-- FUNCTION ONLY. No table, column, row, trigger or existing function changes.
--
-- merge_order_pi_edit_revision() closes the waiting version and records the
-- new one in one transaction, so an Order never has two open revisions, and
-- never loses the waiting one: when propose_order_pi_edit_revision() refuses
-- (who may propose, the reason, the pictures, the PI's state), the closing is
-- rolled back with it. Those rules stay in that one function.
--
-- The closed version keeps its document and reason. A version that was never
-- in force cannot be 'superseded' (order_pi_versions_guard), so it is
-- 'rejected' with the decision reason 'Merged into PI V<n>'. The screens read
-- that exact text and say "Merged into V<n>" (mergedIntoVersion(),
-- src/lib/orders/orderPiVersions.ts).
--
-- LOCK ORDER as approve / propose: the Order first. An approval and a merge of
-- the same version therefore queue on the Order row, and the second is refused.
--
-- ROLLBACK
--   drop function public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid);
--   (Versions already merged keep their row and reason.)

create or replace function public.merge_order_pi_edit_revision(
  p_order_id            uuid,
  p_actor_id            uuid,
  p_proposal            jsonb,
  p_reason              text,
  p_replaces_version_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old  public.order_pi_versions%rowtype;
  v_next integer;
  v_new  jsonb;
begin
  if p_actor_id is null then
    raise exception 'ORDER_SUBMISSION_ACTOR_REQUIRED: an acting employee is required' using errcode = '28000';
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: That Order no longer exists' using errcode = 'P0002';
  end if;

  select * into v_old from public.order_pi_versions
   where id = p_replaces_version_id and order_id = p_order_id for update;
  if not found or v_old.status <> 'pending' or v_old.source_kind <> 'edit' then
    raise exception 'ORDER_PI_MERGE_NOT_WAITING: the revised PI these changes were added to is no longer waiting for a decision'
      using errcode = 'P0001';
  end if;

  select max(version_number) + 1 into v_next from public.order_pi_versions where order_id = p_order_id;

  update public.order_pi_versions
     set status = 'rejected', decided_by = p_actor_id, decided_at = now(),
         decision_reason = format('Merged into PI V%s', v_next)
   where id = v_old.id;

  v_new := public.propose_order_pi_edit_revision(p_order_id, p_actor_id, p_proposal, p_reason);
  if (v_new ->> 'version_number')::integer is distinct from v_next then
    raise exception 'ORDER_PI_MERGE_NUMBER: expected PI V%, recorded V%', v_next, v_new ->> 'version_number'
      using errcode = 'P0001';
  end if;

  return v_new || jsonb_build_object('merged_version_number', v_old.version_number);
end;
$$;

comment on function public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid) is
  'SERVICE ROLE ONLY (the Edit PI route). Adds changes to an in-app revision that still waits for a decision: closes it as ''Merged into PI V<n>'' and records V<n> through propose_order_pi_edit_revision(), in one transaction. Changes nothing in force. 20271088000000.';

revoke execute on function public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid) from public, anon, authenticated;
grant  execute on function public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid) to service_role;

do $$
begin
  if has_function_privilege('authenticated', 'public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.merge_order_pi_edit_revision(uuid, uuid, jsonb, text, uuid)', 'EXECUTE') then
    raise exception 'ASSERTION FAILED: merge_order_pi_edit_revision must be callable by the service role only';
  end if;
end;
$$;
