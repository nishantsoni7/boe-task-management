-- The note above the totals, saved per quotation (owner, 2026-12-10: "save the note per quotation so it shows on the client link"; "Yes, follow
-- versions"). Until now the print page's note ("Prices shared are ex-factory...") lived only in the browser for one download.
--
-- 1. quotations.price_note (text, at most 600 characters): NULL = the standard note, '' = no note, anything else = that note.
-- 2. quotation_price_note_set(id, note): saves it, for whoever may edit the quotation (the same checks as quotation_save); a NULL note goes back to
--    the standard one. It does not touch the products or prices. The updated_at trigger moves the quotation's save stamp, as any save does.
-- 3. quotation_client_doc (what the client link shows and a sent version freezes; last defined in 20270820000000) adds 'price_note': the WORDS
--    the client will read (the standard note written out when the column is NULL), so a frozen version keeps exactly what was sent even if the
--    standard words change later. A version sent before this migration has no key and shows no note. The note reaches a client only with the
--    next version sent (owner: follow versions). quotation_public is NOT changed: it returns the frozen document, which now carries the key.
--    The standard words here must equal PRICE_NOTE_DEFAULT in src/components/quotations/QuotationDocument.tsx (quotations_pglite.mjs checks it).
-- Adds a column (no data changed): take a backup before applying.
--
-- Rollback: re-create quotation_client_doc from 20270820000000; drop function public.quotation_price_note_set(uuid, text);
-- alter table public.quotations drop column price_note.

begin;

alter table public.quotations add column if not exists price_note text;
alter table public.quotations drop constraint if exists quotations_price_note_len;
alter table public.quotations add constraint quotations_price_note_len check (price_note is null or char_length(price_note) <= 600);

create or replace function public.quotation_price_note_default()
returns text language sql immutable set search_path = public, pg_temp
as $$ select 'Prices shared are ex-factory. Fabric and packing, if not considered, will be charged extra as applicable.'::text $$;
revoke all on function public.quotation_price_note_default() from public, anon, authenticated;

create or replace function public.quotation_client_doc(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'client_name', q.client_name, 'project_name', q.project_name, 'contact_name', q.contact_name, 'gst_mode', q.gst_mode,
    'discount_pct', q.discount_pct, 'fabric_amount', q.fabric_amount, 'packing_amount', q.packing_amount,
    'transport_note', q.transport_note, 'valid_days', q.valid_days, 'notes', q.notes,
    'price_note', coalesce(q.price_note, public.quotation_price_note_default()),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'style', x.style, 'multiplier', x.multiplier, 'unit_label', x.unit_label) order by x.position)
                       from public.quotation_areas x where x.quotation_id = q.id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('area_id', l.area_id, 'name', l.name, 'size_text', l.size_text, 'spec', l.spec,
                         'material', l.material, 'finish', l.finish, 'qty_per_unit', l.qty_per_unit, 'qty_fixed', l.qty_fixed,
                         'unit_price', l.unit_price, 'tax_rate', l.tax_rate, 'image_path', l.image_path, 'is_optional', l.is_optional,
                         'client_note', l.client_note)
                       || case when l.client_choices <> '{}'::jsonb
                               then jsonb_build_object('client_choices', (select jsonb_object_agg(e.k, e.v - 'note') from jsonb_each(l.client_choices) e(k, v)))
                               else '{}'::jsonb end
                       || case when l.costing <> '{}'::jsonb and public.quotation_costing_view(l.client_choices, l.costing) is not null
                               then jsonb_build_object('costing_view', public.quotation_costing_view(l.client_choices, l.costing))
                               else '{}'::jsonb end
                       order by l.position)
                       from public.quotation_lines l where l.quotation_id = q.id), '[]'::jsonb))
    || jsonb_strip_nulls(jsonb_build_object('company_name', q.company_name, 'client_gstin', q.client_gstin,
                                             'dimension_unit', case when q.dimension_unit <> 'in' then q.dimension_unit end,
                                             'project_type', q.project_type, 'seats', q.seats, 'lead_time_weeks', q.lead_time_weeks))
  from public.quotations q where q.id = p_id
$$;
revoke all on function public.quotation_client_doc(uuid) from public, anon, authenticated;

create or replace function public.quotation_price_note_set(p_id uuid, p_note text)
returns text language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare a record; q public.quotations; v text := case when p_note is null then null else btrim(p_note) end;
begin
  select * into a from public.quotation_actor();
  select * into q from public.quotations where id = p_id for update;
  if q.id is null or not public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all) then raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) then raise exception 'QUOTATIONS_FORBIDDEN: you may not change this quotation' using errcode = '42501'; end if;
  if q.status in ('confirmed', 'lost', 'archived') then
    raise exception 'QUOTATION_LOCKED: a % quotation cannot be changed; reopen it first', q.status using errcode = '22023';
  end if;
  if char_length(v) > 600 then raise exception 'QUOTATION_INVALID: the note above the totals is at most 600 characters' using errcode = '22023'; end if;
  update public.quotations set price_note = v where id = p_id;
  return coalesce(v, public.quotation_price_note_default());
end $$;
revoke all on function public.quotation_price_note_set(uuid, text) from public, anon;
grant execute on function public.quotation_price_note_set(uuid, text) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.quotation_price_note_set(uuid, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_price_note_set(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.quotation_client_doc(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_client_doc(uuid)', 'execute')
     or has_function_privilege('anon', 'public.quotation_price_note_default()', 'execute') then
    raise exception 'QUOTATION_PRICE_NOTE: function grants are wrong';
  end if;
  if public.quotation_price_note_default() not like 'Prices shared are ex-factory.%' then
    raise exception 'QUOTATION_PRICE_NOTE: the standard note is wrong';
  end if;
  if position('price_note' in pg_get_functiondef('public.quotation_client_doc(uuid)'::regprocedure)) = 0 then
    raise exception 'QUOTATION_PRICE_NOTE: the client document does not carry the note';
  end if;
end $$;

commit;
