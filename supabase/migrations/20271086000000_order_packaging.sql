-- ============================================================================
-- ORDER PACKAGING (owner, 2026-12-29)
-- ============================================================================
-- Per product line of a PI, how it is packed: 'bcf' (bubble + foam + corrugate)
-- or 'carton'; for a carton, whether its cost was charged to the client. No row
-- means not decided yet. Wooden pallets for marble are standard practice and are
-- never recorded. Nothing here blocks submission, approval or dispatch, and no
-- money is written.
--
-- Lines are keyed like the fabric and finish sheet (item_sequence, else the item
-- id), so a re-read workbook keeps what was chosen.
--
-- WHO: the same two rules as the fabric and finish sheet (20270431000000) — the
-- PI's or the Order's readers see; its salesperson / creator / submitter, admins
-- and managers change. No new permission.
--
-- ROLLBACK
--   drop function public.order_packaging_list();
--   drop function public.order_packaging_set(uuid, jsonb);
--   drop function public.order_packaging_read(uuid);
--   drop table public.order_packaging_lines;

do $dep$
begin
  if to_regprocedure('public.can_view_order_submission_fabric_finish(uuid)') is null
     or to_regprocedure('public.can_edit_order_submission_fabric_finish(uuid)') is null
     or to_regprocedure('public.can_read_order_detail(uuid)') is null
     or to_regclass('public.order_submission_fabric_finish_lines') is null then
    raise exception 'DEPENDENCY MISSING: fabric and finish (20270431000000)';
  end if;
end
$dep$;

create table public.order_packaging_lines (
  submission_id  uuid    not null references public.order_submissions(id) on delete cascade,
  line_key       text    not null check (btrim(line_key) <> '' and char_length(line_key) <= 60),
  packaging      text    not null check (packaging in ('bcf', 'carton')),
  carton_charged boolean,
  updated_by     uuid    references public.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  primary key (submission_id, line_key),
  constraint order_packaging_lines_charged_only_for_carton check (packaging = 'carton' or carton_charged is null)
);

alter table public.order_packaging_lines enable row level security;
revoke all on public.order_packaging_lines from anon, authenticated;

comment on table public.order_packaging_lines is
  'How each PI product line is packed (bcf | carton) and, for a carton, whether its cost was charged. No row = not decided. Reached only through order_packaging_* functions (20271086000000).';

-- ── One PI: its lines, what was chosen and what the cost sheet quoted ────────
create or replace function public.order_packaging_read(p_submission_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub   public.order_submissions%rowtype;
  v_order public.orders%rowtype;
  v_lines jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_view_order_submission_fabric_finish(p_submission_id) then
    raise exception 'PACKAGING_FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_sub from public.order_submissions where id = p_submission_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if v_sub.order_id is not null then
    select * into v_order from public.orders where id = v_sub.order_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'key', k.line_key,
           'name', i.product_name,
           'code', i.source_product_code,
           'quantity', i.quantity,
           'dimensions', i.dimensions,
           'image_path', coalesce(
             (select m.storage_path from public.order_submission_item_images m
               where m.item_id = i.id and m.role = 'representative'
               order by m.position limit 1),
             i.image_storage_path),
           'packaging', p.packaging,
           'carton_charged', p.carton_charged,
           'quoted_per_piece', coalesce(f.typed_packing_cost_per_piece, f.sheet_packing_cost_per_piece),
           'quoted_type', coalesce(f.typed_packing_type, f.sheet_packing_type)
         ) order by i.sort_order, i.source_row), '[]'::jsonb)
    into v_lines
    from public.order_submission_items i
    cross join lateral (select coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) as line_key) k
    left join public.order_packaging_lines p
      on p.submission_id = i.submission_id and p.line_key = k.line_key
    left join public.order_submission_fabric_finish_lines f
      on f.submission_id = i.submission_id and f.item_sequence = k.line_key
   where i.submission_id = p_submission_id;

  return jsonb_build_object(
    'found', true,
    'can_edit', public.can_edit_order_submission_fabric_finish(p_submission_id),
    'submission', jsonb_build_object(
      'id', v_sub.id,
      'order_id', v_sub.order_id,
      'order_number', v_order.display_number,
      'client_name', v_sub.client_name,
      'due_date', v_order.due_date,
      'packing_cost', v_sub.packing_cost,
      'packing_cost_meaning', v_sub.packing_cost_meaning),
    'lines', v_lines);
end;
$$;
revoke all on function public.order_packaging_read(uuid) from public, anon;
grant execute on function public.order_packaging_read(uuid) to authenticated;

-- ── Set, change or clear several lines at once ───────────────────────────────
-- p_changes: [{key, packaging: 'bcf' | 'carton' | null, carton_charged: true | false | null}]
create or replace function public.order_packaging_set(p_submission_id uuid, p_changes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_el      jsonb;
  v_key     text;
  v_type    text;
  v_charged boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_edit_order_submission_fabric_finish(p_submission_id) then
    raise exception 'PACKAGING_FORBIDDEN' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 1000 then
    raise exception 'PACKAGING_INVALID: a list of at most 1000 changes is required' using errcode = '22023';
  end if;

  for v_el in select * from jsonb_array_elements(p_changes) loop
    v_key  := v_el ->> 'key';
    v_type := v_el ->> 'packaging';
    if not exists (
      select 1 from public.order_submission_items i
       where i.submission_id = p_submission_id
         and coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) = v_key
    ) then
      raise exception 'PACKAGING_INVALID: that product is not on this PI' using errcode = '22023';
    end if;
    if v_type is null then
      delete from public.order_packaging_lines where submission_id = p_submission_id and line_key = v_key;
      continue;
    end if;
    if v_type not in ('bcf', 'carton') then
      raise exception 'PACKAGING_INVALID: packaging is bcf or carton' using errcode = '22023';
    end if;
    v_charged := case when v_type = 'carton' then (v_el ->> 'carton_charged')::boolean end;
    insert into public.order_packaging_lines (submission_id, line_key, packaging, carton_charged, updated_by, updated_at)
    values (p_submission_id, v_key, v_type, v_charged, auth.uid(), now())
    on conflict (submission_id, line_key) do update set
      packaging = excluded.packaging,
      carton_charged = excluded.carton_charged,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at;
  end loop;

  return public.order_packaging_read(p_submission_id);
end;
$$;
revoke all on function public.order_packaging_set(uuid, jsonb) from public, anon;
grant execute on function public.order_packaging_set(uuid, jsonb) to authenticated;

-- ── Every open Order the caller may read, with its lines. No money. ──────────
create or replace function public.order_packaging_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.module_entry_open('orders') then
    raise exception 'PACKAGING_FORBIDDEN' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'submission_id', s.id,
             'order_number', o.display_number,
             'client_name', s.client_name,
             'due_date', o.due_date,
             'lines', l.lines
           ) order by o.due_date nulls last, o.display_number), '[]'::jsonb)
      from public.orders o
      join public.order_submissions s on s.order_id = o.id and s.status = 'approved'
      cross join lateral (
        select jsonb_agg(jsonb_build_object(
                 'name', i.product_name,
                 'code', i.source_product_code,
                 'quantity', i.quantity,
                 'dimensions', i.dimensions,
                 'packaging', p.packaging
               ) order by i.sort_order, i.source_row) as lines
          from public.order_submission_items i
          left join public.order_packaging_lines p
            on p.submission_id = i.submission_id
           and p.line_key = coalesce(nullif(btrim(i.item_sequence), ''), i.id::text)
         where i.submission_id = s.id
      ) l
     where o.status not in ('cancelled', 'dispatched')
       and l.lines is not null
       and public.can_read_order_detail(o.id)
  );
end;
$$;
revoke all on function public.order_packaging_list() from public, anon;
grant execute on function public.order_packaging_list() to authenticated;
