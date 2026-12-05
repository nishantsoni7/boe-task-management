-- The client's Fabric and packing sheet shows the working (owner, 2026-12-05: "the per piece fabric quantity, how much fabric quantity we have
-- considered, the calculation for that"; "Yes, prepare it"). Until now the client's copy carried only the fabric price per piece
-- (20270820000000: "NEVER the metres of fabric per piece or the rate per metre"); the owner reversed that rule on 5 Dec 2026.
--
-- quotation_costing_view(choices, costing): a PRICED fabric now also carries the metres per piece and the rate per metre:
--      {"fabric": {"per": 1360, "metres": 1.6, "rate": 850} | {"free": true} | {"wait": true}, "packing": {...as before...}}
-- Nothing else changes: "free" and "wait" carry no figure, packing is as it was, and the raw costing is still never put into the document.
-- math.ts costingViewOf is the twin (quotations_pglite.mjs checks they agree).
--
-- Who sees it: quotation_client_doc calls this function (unchanged here), so the client link of a quotation and every version sent FROM NOW ON
-- carry the two extra figures. A version already sent is a frozen copy and stays as it is: its sheet keeps the short sum (per piece x pieces).
-- One function body: no table or row changes, so no backup is needed first.
--
-- Rollback: re-create quotation_costing_view from 20270820000000 (the app reads the two keys only when they are there).

begin;

create or replace function public.quotation_costing_view(p_choices jsonb, p_costing jsonb)
returns jsonb language plpgsql immutable set search_path = public, pg_temp
as $$
declare
  fab jsonb := null; pk jsonb := null; in_use boolean;
  metres numeric := (p_costing #>> '{fabric,metres}')::numeric;
  rate numeric := (p_costing #>> '{fabric,rate}')::numeric;
  per_piece numeric := (p_costing #>> '{packing,per_piece}')::numeric;
  ptype text := nullif(btrim(coalesce(p_costing #>> '{packing,type}', '')), '');
begin
  in_use := nullif(btrim(coalesce(p_choices #>> '{fabric,name}', '')), '') is not null
         or nullif(btrim(coalesce(p_choices #>> '{fabric,code}', '')), '') is not null
         or metres is not null or rate is not null;
  if in_use then
    if rate is null then
      fab := case when p_choices #>> '{fabric,source}' = 'client' then jsonb_build_object('free', true) else jsonb_build_object('wait', true) end;
    elsif coalesce(metres, 0) = 0 then
      fab := jsonb_build_object('wait', true);
    else
      fab := jsonb_build_object('per', round(metres * rate, 2), 'metres', metres, 'rate', rate);
    end if;
  end if;
  if ptype is not null or per_piece is not null then
    pk := case when per_piece is null then jsonb_build_object('wait', true) else jsonb_build_object('per', per_piece) end
          || case when ptype is not null then jsonb_build_object('type', ptype) else '{}'::jsonb end;
  end if;
  if fab is null and pk is null then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object('fabric', fab, 'packing', pk));
end $$;
revoke all on function public.quotation_costing_view(jsonb, jsonb) from public, anon, authenticated;

do $$
declare v jsonb;
begin
  if has_function_privilege('anon', 'public.quotation_costing_view(jsonb, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_costing_view(jsonb, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.quotation_client_doc(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.quotation_client_doc(uuid)', 'execute') then
    raise exception 'QUOTATION_COSTING_VIEW: the functions must stay closed to anon and authenticated';
  end if;
  v := public.quotation_costing_view('{"fabric":{"source":"catalog","status":"to_confirm","name":"Velvet"}}'::jsonb,
                                     '{"fabric":{"metres":1.6,"rate":850},"packing":{"type":"Carton","per_piece":650}}'::jsonb);
  if v <> '{"fabric":{"per":1360,"metres":1.6,"rate":850},"packing":{"per":650,"type":"Carton"}}'::jsonb or v::text like '%per_piece%' then
    raise exception 'QUOTATION_COSTING_VIEW: wrong view %', v;
  end if;
  -- the states without a price are exactly as before: no figure travels with them
  if public.quotation_costing_view('{}'::jsonb, '{}'::jsonb) is not null
     or public.quotation_costing_view('{"fabric":{"source":"client","status":"to_confirm","name":"Own"}}'::jsonb, '{"packing":{"per_piece":0}}'::jsonb) <> '{"fabric":{"free":true},"packing":{"per":0}}'::jsonb
     or public.quotation_costing_view('{"fabric":{"source":"code","status":"to_confirm","code":"F1"}}'::jsonb, '{"packing":{"type":"Crate"}}'::jsonb) <> '{"fabric":{"wait":true},"packing":{"type":"Crate","wait":true}}'::jsonb
     or public.quotation_costing_view('{}'::jsonb, '{"fabric":{"rate":700}}'::jsonb) <> '{"fabric":{"wait":true}}'::jsonb
     or public.quotation_costing_view('{}'::jsonb, '{"fabric":{"metres":0,"rate":700}}'::jsonb) <> '{"fabric":{"wait":true}}'::jsonb then
    raise exception 'QUOTATION_COSTING_VIEW: a state is wrong';
  end if;
end $$;

commit;
