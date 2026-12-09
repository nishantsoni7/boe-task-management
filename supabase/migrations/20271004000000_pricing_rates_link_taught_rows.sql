-- Pricing > Rates, piece 2 step 3 (owner, 9 Dec 2026: "Yes, build step 3"): the owner's rates go into the list, and the
-- rows of the 21 taught products that are priced at one of them are linked to it, so a rate change reaches them.
--
-- WHY. On 8 Dec only 4 of the 143 rows of the 21 submitted cases followed a rate (rate_key), all four an overhead or a
-- margin. 84 rows are a quantity x rate typed by hand, and 12 of their names were priced several ways (Finish at 250 and at
-- 2,000). On 9 Dec the owner said what each depends on: the kind of product (chair, armchair, booth sofa, table, metal chair)
-- and, for tops and table finish, the area. His figures, word for word in the dossier (24, "Step 3").
--
-- WHAT THIS CHANGES (data only; no table, column, function, policy or grant):
--   1. pricing_part_rates: Polish for a chair with arms 700 -> 600; "Metal finish" becomes the dining chair, powder coat
--      rate at 300 (was "powder coating or plating" at 250); 14 new rates (below). The history trigger records each.
--   2. pricing_training_lines: 48 rows of submitted cases get rate_key. A row priced by area (a table top, its wood
--      finish, a woven back) also gets its area as the quantity and amount / area as its rate, so NO row's amount and NO
--      case's taught price changes here. What changes is what a re-price and a quotation's taught price do next: a linked
--      row takes today's rate. The re-price list then shows each product whose linked rows differ from today's rates, and
--      the owner presses Re-price or Keep as taught, as before.
--   36 rows stay typed: the booth sofas' rows, one-off stools, metal frames, small caps, table metal finish and the 14
--   single figures no rate holds yet.
--
-- Every link is matched by case number, row name and taught rate, and must find exactly ONE row, or nothing is applied.
--
-- Rollback (restores the rows and rates exactly):
--   update public.pricing_training_lines l set rate_key = null,
--          quantity = case when m.qty is null then l.quantity else 1 end,
--          rate = case when m.qty is null then l.rate else l.amount end,
--          unit = case when m.qty is null then l.unit else null end
--     from (the same 48-row list below) m ... ;  -- or restore from the backup taken before applying
--   update public.pricing_part_rates set rate = 700 where key = 'polish_arm';
--   update public.pricing_part_rates set detail = 'powder coating or plating', rate = 250 where key = 'metal_finish';
--   delete from public.pricing_part_rates where key in (the 14 new keys below);

-- 1. The rates ───────────────────────────────────────────────────────────────────────────────────────────────────
update public.pricing_part_rates set rate = 600, updated_at = now() where key = 'polish_arm';
update public.pricing_part_rates set detail = 'dining chair, powder coat', rate = 300, updated_at = now() where key = 'metal_finish';

insert into public.pricing_part_rates (key, name, detail, unit, grp, position, seeded, rate) values
  ('x_booth_base',                 'Booth sofa',           'wood in the base only, per seat of 22 in',      'per seat',  'structure', 40, false, 2000),
  ('x_booth_base_heavy',           'Booth sofa',           'wood in the base only, heavy base, 22 in seat', 'per seat',  'structure', 50, false, 2400),
  ('x_booth_back',                 'Booth sofa',           'wood in the base and back, per seat of 22 in',  'per seat',  'structure', 60, false, 2400),
  ('x_booth_back_heavy',           'Booth sofa',           'wood in base and back, heavy base, 22 in seat', 'per seat',  'structure', 70, false, 2800),
  ('x_uph_chair',                  'Seat upholstery',      'chair without arms',                            'each',      'parts',     32, false, 350),
  ('x_seat_pad',                   'Upholstered seat pad', 'chair with arms',                               'each',      'parts',     34, false, 500),
  ('x_back_pad',                   'Upholstered back pad', 'chair with arms',                               'each',      'parts',     36, false, 600),
  ('x_metal_finish_dining_plating','Metal finish',         'dining chair, electroplating',                  'each',      'parts',     56, false, 700),
  ('x_metal_finish_lounge_powder', 'Metal finish',         'lounge chair, powder coat',                     'each',      'parts',     57, false, 500),
  ('x_metal_finish_lounge_plating','Metal finish',         'lounge chair, electroplating',                  'each',      'parts',     58, false, 1200),
  ('x_misc_table',                 'Miscellaneous',        'standard for every table',                      'per table', 'parts',     75, false, 300),
  ('x_top_laminate',               'Table top',            'laminate',                                      'per sq ft', 'parts',     80, false, 280),
  ('x_top_wood',                   'Table top',            'wooden',                                        'per sq ft', 'parts',     82, false, 310),
  ('x_table_finish',               'Wood finish',          'table top, by its area',                        'per sq ft', 'parts',     84, false, 100);

-- 2. The links ───────────────────────────────────────────────────────────────────────────────────────────────────
-- case number, row name (lower case), the rate it was taught at, the rate it follows, and for a row priced by area its
-- area in sq ft (tables: width x depth / 144, the round T-1 by its square board; woven backs: amount / 350).
create temporary table rate_links (case_no bigint, element text, taught numeric, rate_key text, qty numeric, unit text) on commit drop;
insert into rate_links values
  -- Finish: metal by chair type, wood by chair or armchair. The two booth sofas stay typed.
  (22, 'finish', 250, 'x_metal_finish_lounge_powder', null, null),
  (23, 'finish', 250, 'metal_finish', null, null),
  (25, 'finish', 250, 'metal_finish', null, null),
  (3,  'finish', 450, 'polish', null, null),
  (21, 'finish', 450, 'polish_arm', null, null),
  (20, 'finish', 500, 'polish_arm', null, null),
  (12, 'finish', 550, 'polish_arm', null, null),
  (18, 'finish', 550, 'polish_arm', null, null),
  (11, 'finish', 600, 'polish_arm', null, null),
  (19, 'finish', 600, 'polish_arm', null, null),
  (1,  'finish', 700, 'polish_arm', null, null),
  -- Wooden structure: chair, armchair. The 72 in booth sofa (#10) stays typed until its tier is picked.
  (3,  'wooden structure', 1900, 'struct_le40', null, null),
  (21, 'wooden structure', 1950, 'struct_arm', null, null),
  (1,  'wooden structure', 2200, 'struct_arm', null, null),
  (11, 'wooden structure', 2200, 'struct_arm', null, null),
  (18, 'wooden structure', 2200, 'struct_arm', null, null),
  (20, 'wooden structure', 2200, 'struct_arm', null, null),
  (12, 'wooden structure', 2300, 'struct_arm', null, null),
  (19, 'wooden structure', 2300, 'struct_arm', null, null),
  -- Seat upholstery: chair without arms, armchair.
  (3,  'seat upholstery', 350, 'x_uph_chair', null, null),
  (12, 'seat upholstery', 350, 'uph_arm', null, null),
  (11, 'seat upholstery', 500, 'uph_arm', null, null),
  (1,  'seat upholstery', 650, 'uph_arm', null, null),
  -- Seat cushion at the saved 350.
  (22, 'seat cushion', 350, 'cushion', null, null),
  (23, 'seat cushion', 350, 'cushion', null, null),
  -- Upholstered pads on the wooden armchairs.
  (21, 'seat', 400, 'x_seat_pad', null, null),
  (20, 'seat', 500, 'x_seat_pad', null, null),
  (18, 'seat', 550, 'x_seat_pad', null, null),
  (21, 'back', 400, 'x_back_pad', null, null),
  (18, 'back', 600, 'x_back_pad', null, null),
  (20, 'back', 600, 'x_back_pad', null, null),
  -- Cane: a back already priced as 2.4 sq ft at 350, the three woven backs by area, and #3's cane weaving.
  (12, 'back', 350, 'cane', null, null),
  (19, 'back weaving', 1100, 'cane', 3.143, 'sq ft'),
  (23, 'back weaving', 1600, 'cane', 4.571, 'sq ft'),
  (1,  'back weaving', 1800, 'cane', 5.143, 'sq ft'),
  (3,  'cane weaving', 350, 'cane', null, null),
  -- Miscellaneous: 200 on a chair, 300 on a table.
  (3,  'miscellaneous', 200, 'misc', null, null),
  (18, 'other', 200, 'misc', null, null),
  (19, 'other', 200, 'misc', null, null),
  (20, 'other', 200, 'misc', null, null),
  (21, 'other', 200, 'misc', null, null),
  (23, 'other', 200, 'misc', null, null),
  (24, 'other', 200, 'x_misc_table', null, null),
  (26, 'other', 200, 'x_misc_table', null, null),
  -- The two tables: laminate top and wood finish by the top's area.
  (24, 'top', 1875, 'x_top_laminate', 6.25, 'sq ft'),
  (26, 'top', 4050, 'x_top_laminate', 12.573, 'sq ft'),
  (24, 'wood finish', 500, 'x_table_finish', 6.25, 'sq ft'),
  (26, 'wood finish', 900, 'x_table_finish', 12.573, 'sq ft');

do $$
declare m record; n int;
begin
  if (select count(*) from rate_links) <> 48 then
    raise exception 'RATE_LINKS: expected 48 links';
  end if;
  for m in select * from rate_links loop
    select count(*) into n
    from public.pricing_training_lines l join public.pricing_training_cases c on c.id = l.case_id
    where c.case_no = m.case_no and c.status = 'submitted' and lower(btrim(l.element)) = m.element
      and l.rate = m.taught and l.rate_key is null and l.calc is null and l.quantity is not null;
    if n <> 1 then
      raise exception 'RATE_LINKS: case % row "%" at % matched % rows, expected exactly 1', m.case_no, m.element, m.taught, n;
    end if;
    if not exists (select 1 from public.pricing_part_rates where key = m.rate_key and rate is not null) then
      raise exception 'RATE_LINKS: rate % does not exist', m.rate_key;
    end if;
  end loop;
end $$;

update public.pricing_training_lines l
set rate_key = m.rate_key,
    quantity = coalesce(m.qty, l.quantity),
    rate = case when m.qty is null then l.rate else round(l.amount / m.qty, 2) end,
    unit = coalesce(m.unit, l.unit)
from rate_links m, public.pricing_training_cases c
where c.id = l.case_id and c.case_no = m.case_no and c.status = 'submitted'
  and lower(btrim(l.element)) = m.element and l.rate = m.taught and l.rate_key is null;

-- 3. Self-checks ───────────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if (select count(*) from public.pricing_training_lines l join rate_links m on m.rate_key = l.rate_key
        join public.pricing_training_cases c on c.id = l.case_id and c.case_no = m.case_no
      where lower(btrim(l.element)) = m.element) <> 48 then
    raise exception 'RATE_LINKS: 48 rows must be linked';
  end if;
  -- No linked row's amount moved by more than a rupee: the taught prices are untouched.
  if exists (select 1 from public.pricing_training_lines l join rate_links m on m.rate_key = l.rate_key
               join public.pricing_training_cases c on c.id = l.case_id and c.case_no = m.case_no
             where lower(btrim(l.element)) = m.element and abs(l.quantity * l.rate - l.amount) >= 1) then
    raise exception 'RATE_LINKS: a linked row no longer works out to its taught amount';
  end if;
  if (select rate from public.pricing_part_rates where key = 'polish_arm') <> 600
     or (select rate from public.pricing_part_rates where key = 'metal_finish') <> 300
     or (select count(*) from public.pricing_part_rates where key like 'x\_%' escape '\' and key in (
           'x_booth_base', 'x_booth_base_heavy', 'x_booth_back', 'x_booth_back_heavy', 'x_uph_chair', 'x_seat_pad', 'x_back_pad',
           'x_metal_finish_dining_plating', 'x_metal_finish_lounge_powder', 'x_metal_finish_lounge_plating', 'x_misc_table',
           'x_top_laminate', 'x_top_wood', 'x_table_finish')) <> 14 then
    raise exception 'RATE_LINKS: the rates were not saved as given';
  end if;
end $$;
