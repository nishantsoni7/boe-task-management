// Hotel Catalog, step 2: the room pieces. One list holds, for every piece, its name, its block model (the grey size
// guide) and the fixed words that describe how it is built. Client-safe and pure.
//
// WHY ONE LIST: staff never write a prompt, and the catalog must look like one catalog. Every room piece is asked
// for with the same design words (copy the LOCKED bed), the same shot and its own size guide, so the only thing
// that differs between two pieces is the piece.
//
// The numbers come from the standard sizes (sizes.ts), which an approver can change. At DEFAULT_SIZES the block
// models and the words are exactly the ones tested on paid pictures (3 Dec 2026); a test holds them to that.

import { asSentence, BED_PIECE, FABRIC_FROM_BED, SHOT, type Edition } from './catalog'
import { briefFabric, briefLine, briefLook, CRAFT, motifRule, lookFor, NOT_THE_MOTIF, OWN_DETAILS_ONLY, SEATING, STONE_TOPS, WALL_HUNG } from './library'
import { BED_CAMERA, bedKingBoxes, pieceCamera, type Box, type Camera, type Headboard } from './sizeGuide'
import type { Sizes } from './sizes'

export type Piece = {
  key: string
  label: string
  /** A bed set: asks the headboard question, keeps the bed's camera and shot. */
  bedSet?: true
  /** What the size cannot say, shown under the size (the pantry unit's parts). */
  note?: string
  boxes: (headboard: Headboard, sizes: Sizes) => Box[]
  /**
   * How the piece is built. Says nothing about wood, colour or upholstery: those come from the locked bed.
   * `themed`: the collection has a design theme, which decides the style (only the bedside table's words differ).
   */
  words: (headboard: Headboard, sizes: Sizes, themed?: boolean) => string
  /**
   * Every room piece but the beds and the bedside: what it must have (size, seat height, arms, drawers, doors, storage) and
   * nothing about its design. Used instead of `words` when the collection's range brief has a line for it (owner,
   * 4 Dec 2026: the tuned chair words drew the same chair in every collection). `own` is that line.
   */
  must?: (sizes: Sizes, own?: string) => string
  /** Business hotel edition: panel furniture fixed to the wall on site. */
  builtIn?: true
  /** What its grey size guide cannot show, added to the words about it. */
  guide?: string
}

const SEAT_GUIDE = 'The block model shows the outer size and the seat height only, not the design.'

// Owner, 19 Dec 2026: Fern's study chair line named low arms and the first picture came without them ("No arms, or arms").
const namesArms = (own: string) => /\barms?\b/i.test(own) && !/\b(armless|no arms?|without arms?)\b/i.test(own)

// Owner, 4 Dec 2026: the stone-topped coffee table was "very heavy", so the top stays thin; 5 Dec: stone tops are allowed on coffee tables.
const COFFEE_MUST = 'A thin top about 1 inch thick, in wood, or in stone where the design names it. It must not look like a dining table, a desk or a stool. No drawer, box or basket anywhere, and no cut-out, slot, handle or finger pull: the top is plain, flat and empty. The block model shows the outer size only, not the design.'

const legs = (w: number, d: number, h: number, t = 2): Box[] => [
  [1, 1, 0, t, t, h], [w - 1 - t, 1, 0, t, t, h], [1, d - 1 - t, 0, t, t, h], [w - 1 - t, d - 1 - t, 0, t, t, h],
]

export const PIECES: readonly Piece[] = [
  {
    key: BED_PIECE, label: 'King bed', bedSet: true,
    boxes: bedKingBoxes,
    words: () => '', // the king bed is made from photographs of the real bed: bedPrompt in catalog.ts
  },
  {
    // Two bases 4 inches larger than the single mattress, with one bedside table between them.
    key: 'bed_twin', label: 'Twin beds', bedSet: true,
    boxes: (headboard, s) => {
      const { w: mw, l: ml } = s.bed_twin
      const { w: bw, d: bd, h: bh } = s.bedside
      const baseW = mw + 4, baseD = ml + 4, x2 = baseW + bw + 2
      return [
        ...(headboard === 'wide'
          ? [[0, baseD, 0, x2 + baseW, 3, 44] as const]
          : [[0, baseD, 0, baseW, 3, 44] as const, [x2, baseD, 0, baseW, 3, 44] as const]),
        [0, 0, 0, baseW, baseD, 12], [x2, 0, 0, baseW, baseD, 12],
        [2, 2, 12, mw, ml, 10], [x2 + 2, 2, 12, mw, ml, 10],
        [baseW + 1, baseD - bd, 0, bw, bd, bh],
      ]
    },
    words: (headboard, s) => [
      'A twin hotel bed set: TWO single beds side by side, each built exactly like the bed in IMAGE 1 but narrower, with ONE bedside table between them (standing or hung exactly as in IMAGE 1) and none at the outer sides.',
      `Each bed carries a single mattress ${s.bed_twin.w} inches wide, ${s.bed_twin.l} inches long and 10 inches thick, made up exactly like the bed in IMAGE 1: the same linen, one pillow, one lumbar cushion and a runner across the foot. The runner and the lumbar cushions are the very fabric and colour of the runner and cushions in IMAGE 1.`,
      'The bedside table is the same bedside table as in IMAGE 1.',
      headboard === 'wide'
        ? 'ONE continuous headboard runs behind both beds and the bedside table.'
        : 'Each bed has its own headboard, only as wide as that bed; the wall shows between them above the bedside table, and no part of a headboard stands behind it. The two beds are identical. Each headboard is centred on its own bed and symmetrical: its left half mirrors its right half. Where the headboard in IMAGE 1 is divided into panels, arches or channels, each twin headboard has a smaller number of them, whole and all of one width, the same number on both beds, filling the width exactly between its two back posts or outer edges: none cut, squeezed, left over or crossed by a post.',
    ].join(' '),
  },
  {
    key: 'bedside', label: 'Bedside table',
    boxes: (_, s) => [[0, 0, 0, s.bedside.w, s.bedside.d, s.bedside.h]],
    // Part for part: with only "exactly the bedside table in IMAGE 1" the design words turned it into a table on legs.
    words: (_, { bedside: { w, d, h } }, themed) => `A bedside table, ${w} inches wide, ${d} inches deep, ${h} inches high, shown alone: copy the bedside table that stands beside the bed in IMAGE 1 part for part. ${themed
      ? 'Its materials, top, base or legs, edges, drawer and pull exactly as in IMAGE 1. No part that the one in IMAGE 1 does not have.'
      : 'A simple cube that stands on the floor, with one flush drawer at the top that has a small recessed finger pull, and an open niche below. No legs and no extra shelf unless the one in IMAGE 1 has them.'}`,
  },
  {
    key: 'study_table', label: 'Study table',
    boxes: (_, { study_table: { w, d, h } }) => [[0, 0, h - 1.5, w, d, 1.5], ...legs(w, d, h - 1.5), [3, 2, h - 5.5, w - 6, d - 4, 4]],
    words: (_, { study_table: { w, d, h } }) => `A hotel study table (writing desk), ${w} inches wide, ${d} inches deep, ${h} inches high. A flat top panel about 1.5 inches thick. Four straight square solid-wood legs about 2 inches thick with eased edges, one at each corner. A slim apron under the top with one flush drawer in the centre. A small round cable grommet sits in the top near the back right corner. Open knee space below, no shelf, no stretcher.`,
    // shortcut: a wall-hung desk's grey size guide still shows four legs; draw it hung if pictures come back on legs.
    must: ({ study_table: { w, d, h } }, own) => `A hotel study table (writing desk), ${w} inches wide and ${d} inches deep, ${own && WALL_HUNG.test(own) ? `fixed to the wall with open floor under it (no legs, not standing on the floor), its top ${h} inches above the floor` : `standing on the floor, ${h} inches high`}. A flat writing top. One flush drawer under the top, in the centre, with the pull THIS PIECE'S DESIGN names for it, or no pull when it names none. A small round cable grommet in the top near the back right corner. Open knee space under the drawer: no shelf, cupboard or panel where the knees go. No stone. The block model shows the outer size only, not the design.`,
  },
  {
    key: 'study_chair', label: 'Study chair',
    boxes: (_, { study_chair: { w, d, h, seat } }) => [
      [0, 0, seat - 4, w, d - 2, 4], [0, d - 2, seat - 4, w, 2, h - seat + 4],
      [0, 0, 0, 2, 2, seat - 4], [w - 2, 0, 0, 2, 2, seat - 4], [0, d - 2, 0, 2, 2, seat - 4], [w - 2, d - 2, 0, 2, 2, seat - 4],
    ],
    words: (_, { study_chair: { w, d, h, seat } }) => `A hotel study chair with a seat height of ${seat} inches, about ${w} inches wide, ${d} inches deep and ${h} inches high. A solid-wood frame with no arms. Four solid-wood legs that TAPER gently from about 1.75 inches square under the seat to about 1.1 inches at the floor, tapered on the two inside faces only so the outside faces stay straight and vertical, with eased edges and a small chamfer at each foot. The back legs continue straight up as the two side posts of the back and lean back very slightly. Not boxy, not turned, no carving. A fixed upholstered seat pad. The slightly reclined back is a solid-wood frame (the two side posts and a top rail) around a flat upholstered panel set inside it: the top rail has a slim open hand-hold slot cut right through it, and seen from behind the panel sits within the frame, so the wood frame shows all round it. The panel is plain, with no buttons, no piping and no stitching lines. No drawer, no pull and no slot anywhere: under the seat is only the plain frame. The block model shows the outer size and the seat height only.`,
    must: ({ study_chair: { w, d, h, seat } }, own) => `A hotel study chair (desk chair) for the study table, with a seat height of ${seat} inches, about ${w} inches wide, ${d} inches deep and ${h} inches high. ${own && namesArms(own) ? "It has an arm at each side, as THIS PIECE'S DESIGN names them, their tops no higher than about 25 inches so they slide under the desk top." : 'No arms, or arms whose tops are no higher than about 25 inches so they slide under the desk top.'} A slim, light desk chair, not an armchair or a wing chair: a seat cushion about 2.5 to 3 inches thick, a back and any sides no thicker than about 2 inches, slim legs about 1.25 inches thick, and a back that is no wider than the seat. No drawer and no pull. ${SEAT_GUIDE}`,
  },
  {
    key: 'wardrobe', label: 'Wardrobe',
    boxes: (_, { wardrobe: { w, d, h } }) => [[0, 0, 0, w, d, 4], [0, 0, 4, w, d, h - 4]],
    words: (_, { wardrobe: { w, d, h } }) => `A hotel wardrobe, ${w} inches wide, ${d} inches deep, ${h} inches high. A plain tall carcass. Two full-height flat doors with calm vertical veneer grain that meet at the centre. ONE shared finger pull exactly where the two doors meet: a single slim vertical recess cut into the meeting edges of both doors at hand height, half in each door. No other pull, slot, groove or handle anywhere on either door. The carcass stands on a slightly recessed closed plinth about 4 inches high. Doors closed.`,
    must: ({ wardrobe: { w, d, h } }) => `A hotel wardrobe, ${w} inches wide, ${d} inches deep and ${h} inches high. A tall carcass with TWO full-height hinged doors that meet at the centre. The pulls sit at hand height near the meeting edges, as THIS PIECE'S DESIGN names them, or one shared recessed finger pull where the doors meet when it names none. The carcass stands on a slightly recessed plinth unless the design names legs or a base frame. Doors closed. No stone and no mirror on the outside. The block model shows the outer size only, not the design.`,
  },
  {
    key: 'lounge_chair', label: 'Lounge chair',
    boxes: (_, { lounge_chair: { w, d, h, seat } }) => [
      [3, 0, seat - 7, w - 6, d - 6, 7], [3, d - 6, seat - 7, w - 6, 6, h - seat + 7],
      [0, 0, 0, 3, d, seat + 6], [w - 3, 0, 0, 3, d, seat + 6],
    ],
    words: (_, { lounge_chair: { w, d, h, seat } }) => `A hotel lounge chair with a seat height of ${seat} inches, about ${w} inches wide, ${d} inches deep and ${h} inches high. An exposed solid-wood frame, four straight square legs with eased edges, and open sides with a flat wooden armrest on each side. A thick loose seat cushion and a loose back cushion with neat piped edges. No drawer and no pull. The block model shows the outer size and the seat height only; the arms are open frames, not solid slabs.`,
    must: ({ lounge_chair: { w, d, h, seat } }) => `A hotel lounge chair (armchair) with a seat height of ${seat} inches, about ${w} inches wide, ${d} inches deep and ${h} inches high, with arms or wrapped sides to rest the arms on. No drawer and no pull. ${SEAT_GUIDE}`,
  },
  {
    key: 'coffee_table', label: 'Coffee table',
    // A thin top on four tall legs with an apron came back as a small dining table (3 Dec 2026): low-table build instead.
    boxes: (_, { coffee_table: { w, d, h } }) => [
      [0, 0, h - 1, w, d, 1],
      [0, 0, 0, 2.5, 2.5, h - 1], [w - 2.5, 0, 0, 2.5, 2.5, h - 1], [0, d - 2.5, 0, 2.5, 2.5, h - 1], [w - 2.5, d - 2.5, 0, 2.5, 2.5, h - 1],
      [2.5, 2.5, 4, w - 5, d - 5, 1],
    ],
    words: (_, { coffee_table: { w, d, h } }) => `A LOW rectangular hotel coffee table for the sofa, ${w} inches wide, ${d} inches deep and only ${h} inches high: low and wide, about the height of a sofa seat, more than twice as wide as it is high. A solid top 25 mm (1 inch) thick, no thicker. Four short, sturdy square solid-wood legs about 2.5 inches thick, flush with the corners of the top, with no apron under the top. One open lower shelf about 4 inches above the floor, fixed between the legs. It must not look like a dining table or a desk. No drawer, box or basket anywhere, and no cut-out, slot, handle or finger pull: the top and the shelf are plain, flat and empty.`,
    must: ({ coffee_table: { w, d, h } }) => `A LOW hotel coffee table for the sofa, ${w} inches wide, ${d} inches deep and only ${h} inches high: low and wide, about the height of a sofa seat. ${COFFEE_MUST}`,
  },
  {
    key: 'coffee_table_round', label: 'Round coffee table',
    // Four legs joined by an apron under a small round top came back as a tall side or dining table (3 Dec 2026).
    // The owner wants a simple open table: four round legs and one open round shelf near the floor, no apron.
    boxes: (_, { coffee_table_round: { dia, h } }) => {
      const near = dia * 0.2 - 0.75, far = dia * 0.8 - 0.75 // 1.5-inch legs set in, 60% of the top's width apart
      const shelf = dia * 0.85 // the legs stand on the shelf's rim
      const leg = (x: number, y: number) => [x, y, 0, 1.5, 1.5, h - 1, true] as const
      // A leg runs through the shelf, which the guide's block order cannot judge: the back leg is listed before the shelf.
      return [[0, 0, h - 1, dia, dia, 1, true], leg(near, far), [(dia - shelf) / 2, (dia - shelf) / 2, 4, shelf, shelf, 1, true], leg(near, near), leg(far, near), leg(far, far)]
    },
    words: (_, { coffee_table_round: { dia, h } }) => `A LOW, SIMPLE ROUND hotel coffee table: a circular solid top ${dia} inches in diameter and 25 mm (1 inch) thick, no thicker, only ${h} inches high, so the top is wider than the table is high. Four slim straight ROUND solid-wood legs, set in from the edge of the top and fixed straight into its underside. One open ROUND shelf about 4 inches above the floor, a little smaller than the top, fixed between the four legs. No apron, no rail, no closed base: it is open between the top and the shelf. It must not look like a dining table or a stool. The top and the shelf are circles, not squares, and the legs are round, not square. No drawer, box or basket anywhere, and no cut-out, slot, handle or finger pull: the top and the shelf are plain, flat and empty.`,
    must: ({ coffee_table_round: { dia, h } }) => `A LOW ROUND hotel coffee table, its top a circle ${dia} inches in diameter, only ${h} inches high, so the top is wider than the table is high. ${COFFEE_MUST}`,
  },
  {
    key: 'bench', label: 'Bench',
    boxes: (_, { bench: { w, d, h } }) => [[0, 0, h - 4, w, d, 4], ...legs(w, d, h - 4)],
    words: (_, { bench: { w, d, h } }) => `A hotel bed-end bench, ${w} inches wide, ${d} inches deep, ${h} inches high. A solid-wood frame with four straight square legs with eased edges and a slim apron, and a fixed upholstered seat pad about 4 inches thick across the whole top. No back, no arms, no drawer and no pull.`,
    must: ({ bench: { w, d, h } }) => `A hotel bed-end bench for the foot of the bed, ${w} inches wide, ${d} inches deep and ${h} inches high, with an upholstered seat across the whole top. No back and no arms. No drawer and no pull. The block model shows the outer size only, not the design.`,
  },
  {
    key: 'luggage_rack', label: 'Luggage rack',
    // Owner, 3 Dec 2026: the back rail came back about 7 inches above the slats (about 30 high against the 24 printed),
    // so the typed height is now the top of the rail, 3 inches above the slats. The model draws the rail about twice
    // as high as asked: these words gave the owner's pick (about 6 inches) twice, and asking for 6 gave about 10 (#1118),
    // so keep asking for 3. Back legs first, rail posts after the slats, front legs last: the guide paints in this order.
    boxes: (_, { luggage_rack: { w, d, h } }) => {
      const [fl, fr, bl, br] = legs(w, d, h - 5)
      return [bl, br, [2, 2, 5, w - 4, d - 4, 1.5], [0, 0, h - 5, w, d, 2],
        [1, d - 3, h - 3, 2, 2, 3], [w - 3, d - 3, h - 3, 2, 2, 3], [1, d - 3, h - 1.5, w - 2, 2, 1.5], fl, fr]
    },
    words: (_, { luggage_rack: { w, d, h } }) => `A hotel luggage rack, ${w} inches wide, ${d} inches deep and ${h} inches high overall. A solid-wood frame with four straight square legs with eased edges. The top is made of evenly spaced flat wooden slats that run from front to back, ${h - 3} inches above the floor. Along the back, the two back legs carry on up only 3 inches above the slats and hold one slim horizontal wooden rail: the top of that rail is the highest point of the rack, exactly ${h} inches above the floor, and the gap between the slats and the rail is open. It is a LOW rail that keeps a suitcase off the wall: no back board, no tall back, nothing rises higher than the rail. One flat shelf near the floor for shoes. No drawer, no door, no pull and no slot anywhere, no luggage on it.`,
    must: ({ luggage_rack: { w, d, h } }) => `A hotel luggage rack, ${w} inches wide, ${d} inches deep and ${h} inches high overall. The top that carries a suitcase is ${h - 3} inches above the floor, made of evenly spaced flat wooden slats unless THIS PIECE'S DESIGN names straps. Along the back, two short posts carry on up only 3 inches above that top and hold one slim horizontal wooden rail: the top of that rail is the highest point of the rack, exactly ${h} inches above the floor, and the gap between the top and the rail is open. It is a LOW rail that keeps a suitcase off the wall: no back board, no tall back, nothing rises higher than the rail. One shelf near the floor for shoes. No drawer, no door, no pull and no slot anywhere, no luggage on it. The block model shows the outer size only, not the design.`,
  },
  {
    key: 'pantry_unit', label: 'Pantry unit', note: 'Mini fridge behind a door, one drawer, marble top, 3-inch wooden rim at the back and sides',
    // The typed height is the overall height, rim included (the PDF prints it), so the marble sits 3 inches lower.
    // Owner, 3 Dec 2026: the lower part is a door, so its pull sits on its opening edge, not centred like a drawer's.
    boxes: (_, { pantry_unit: { w, d, h } }) => [
      [1, 1, 0, w - 2, d - 2, 3], [0, 0, 3, w, d, h - 7], [0, 0, h - 4, w, d, 1],
      [0, d - 0.75, h - 3, w, 0.75, 3], [0, 0, h - 3, 0.75, d - 0.75, 3], [w - 0.75, 0, h - 3, 0.75, d - 0.75, 3],
    ],
    words: (_, { pantry_unit: { w, d, h } }) => `A hotel pantry unit (minibar cabinet), ${w} inches wide, ${d} inches deep, ${h} inches high overall. A plain carcass on a slightly recessed closed plinth. At the top, one flush drawer across the full width with a finger cut-out centred in its top edge. Below it, one flat hinged DOOR that hides a mini fridge: it is a door, not a drawer, so its only pull is one slim vertical finger recess cut into its right-hand opening edge near the top, and there is no cut-out in the middle of its top edge. The top surface is a slab of white marble with soft grey veining, about 1 inch thick, ${h - 3} inches above the floor. On the top, a solid-wood upstand panel 3 inches high and about 3/4 inch thick runs along the back and along both sides, flush with the outside of the cabinet and joined at the two back corners, so items on the marble cannot fall off; the front edge is open with no panel. On EACH side panel, low down where the mini fridge sits, three slim horizontal vent slots with rounded ends let the fridge's warm air out: each about 8 inches long and 3/8 inch high, stacked about 1 inch apart and neatly aligned as one calm group, so they read as a design detail; the same three on both sides and no other vents. Door and drawer closed, nothing on the top.`,
    must: ({ pantry_unit: { w, d, h } }) => `A hotel pantry unit (minibar cabinet), ${w} inches wide, ${d} inches deep and ${h} inches high overall. At the top, one flush drawer across the full width. Below it, one flat hinged DOOR that hides a mini fridge: it is a door, not a drawer. The drawer and the door each have ONE pull, as THIS PIECE'S DESIGN names it, the door's near the top of its right-hand opening edge; where it names none, a finger cut-out centred in the drawer's top edge and one slim vertical finger recess cut into the door's right-hand opening edge near the top. The top surface is a slab of stone about 1 inch thick, ${h - 3} inches above the floor: white marble with soft grey veining unless THIS PIECE'S DESIGN names another stone. On the top, a wooden upstand panel 3 inches high and about 3/4 inch thick runs along the back and along both sides, joined at the two back corners; the front edge is open. On EACH side panel, low down, three slim horizontal vent slots with rounded ends, each about 8 inches long and 3/8 inch high, stacked about 1 inch apart; the same three on both sides and no other vents. It stands on a slightly recessed closed plinth unless the design names legs or a base frame. Door and drawer closed, nothing on the top. The block model shows the outer size only, not the design.`,
  },
  {
    key: 'tv_unit', label: 'TV unit',
    // Owner, 3 Dec 2026: on a closed plinth it read as a sideboard; it is now a low box on 6 inch legs (18 overall
    // as standard, so a 12 inch box), and each end door's pull is on its side edge, not its top.
    boxes: (_, { tv_unit: { w, d, h } }) => [
      [0, d - 1.75, 0, 1.75, 1.75, 6], [w - 1.75, d - 1.75, 0, 1.75, 1.75, 6], [0, 0, 0, 1.75, 1.75, 6], [w - 1.75, 0, 0, 1.75, 1.75, 6],
      [0, 0, 6, w, d, h - 6],
    ],
    // A 12 inch box is about 10.5 inside, so a shelf in the open middle would leave two useless 5 inch slots: one bay.
    words: (_, { tv_unit: { w, d, h } }) => `A LOW, long, slim hotel TV unit (media console) on legs, ${w} inches wide, ${d} inches deep and only ${h} inches high overall. PROPORTIONS, the most important part: a flat cabinet box only ${h - 6} inches tall, about ${Math.round(w / (h - 6))} times as wide as it is tall, lifted on four legs exactly 6 inches high, so the clear gap under the box is half the height of the box; seen from the front, the box is a long low slab and the floor shows under it across the full width. The four legs are straight square solid wood, about 1.75 inches thick, one under each of the four corners of the box, flush with its outer faces; the top of each leg meets the flat underside of the box directly. There is only ONE frame, the box itself: no second frame, base or stand under the box, and nothing joins the legs (no apron, no rail, no stretcher, no skirting); below the box there is only the four bare legs and open air. Not a sideboard, not a plinth. One flat hinged door at the left end and one at the right end, each about 14 inches wide and as tall as the box; each door's only pull is one short slim vertical finger recess, about 5 inches long, cut into its inner side edge (the edge next to the open middle) and centred on the door's height; nothing is cut into the top edge of either door. Between the two doors, ONE open bay the full inner height of the box, with no shelf in it; its back panel has one round cable hole about 2 inches across, centred left to right, for the TV and set-top box wires. Doors closed. No television, nothing on or in the unit.`,
    // shortcut: a wall-hung unit's grey size guide still shows the four legs (as the bedside's); draw it hung if pictures come back on legs.
    must: ({ tv_unit: { w, d, h } }, own) => `A LOW, long, slim hotel TV unit (media console), ${w} inches wide and ${d} inches deep, ${own && WALL_HUNG.test(own) ? `hung on the wall with open floor under it (no legs, not standing on the floor), its top ${h} inches above the floor` : `standing on the floor, only ${h} inches high overall, its box lifted so the floor shows under it`}. A long, low box, many times as wide as it is tall. One flat door at the left end and one at the right end, each about 14 inches wide; each door has ONE pull, as THIS PIECE'S DESIGN names it, near its inner side edge (the edge next to the open middle); where it names none, one short slim vertical finger recess cut into that edge. Between the two doors, ONE open bay the full inner height of the box, with no shelf in it, and one round cable hole about 2 inches across in its back panel. No stone anywhere. Doors closed. No television, nothing on or in the unit. The block model shows the outer size only, not the design.`,
  },
  {
    // A sofa-cum-bed looks the same closed.
    key: 'sofa', label: 'Sofa',
    boxes: (_, { sofa: { w, d, h, seat } }) => [
      [5, 0, seat - 8, w - 10, d - 6, 8], [5, d - 6, seat - 8, w - 10, 6, h - seat + 8],
      [0, 0, 0, 5, d, seat + 7], [w - 5, 0, 0, 5, d, seat + 7],
    ],
    words: (_, { sofa: { w, d, h, seat } }) => `A hotel two-seater sofa, ${w} inches wide, about ${d} inches deep and ${h} inches high, with a seat height of ${seat} inches. An exposed solid-wood base frame on four short straight square legs, with an arm at each side. Two loose seat cushions and two loose back cushions with neat piped edges. No drawer and no pull in the base, no scatter cushions. The block model shows the outer size and the seat height only.`,
    must: ({ sofa: { w, d, h, seat } }) => `A hotel two-seater sofa for two people, ${w} inches wide, about ${d} inches deep and ${h} inches high, with a seat height of ${seat} inches and an arm at each side. No drawer and no pull, no scatter cushions. ${SEAT_GUIDE}`,
  },
  // Owner, 5 Dec 2026: the Business hotel edition's built-in pieces (plan step 2), from his references of open
  // wardrobes, entrance units, pantry niches and wall desks. Our own words; the pictures stay outside the repository.
  {
    key: 'bedside_wall', note: 'One drawer over an open niche, a hidden light under the box, open floor below', label: 'Wall-hung bedside', builtIn: true,
    // A wall drawn in the guide read as a pedestal under the box (rendered 5 Dec 2026): the guide is the box alone.
    guide: 'It shows the box only: the box hangs on the wall with open floor under it.',
    boxes: (_, { bedside_wall: { w, d, h } }) => [[0, 0, 0, w, d, h]],
    words: (_, { bedside_wall: { w, d, h, top } }) => `A wall-hung hotel bedside table, ${w} inches wide, ${d} inches deep and ${h} inches tall, shown alone, fixed to the wall with its top ${top} inches above the floor and open floor under it: no legs, nothing stands on the floor. A crisp straight box of veneered panels with one flush drawer at the top over an open niche; the drawer's pull as on the bedside table in IMAGE 1, or a small recessed finger pull. A soft warm light strip hidden under the box glows on the wall below it. The top is plain. Drawer closed, nothing on it.`,
  },
  {
    key: 'desk_tv_wall', label: 'Desk and TV wall', builtIn: true,
    note: 'Desk with a drawer and a cable grommet, an end panel under the desk end, a hung two-drawer TV cabinet, a back panel with a cable opening and a light strip',
    guide: 'Only the desk end panel and the back panel reach the floor: the TV cabinet hangs on the wall with open floor under it.',
    // The desk at the left, the TV cabinet at the right, one back panel along the whole wall. First paid picture (5 Dec
    // 2026): four drawers in the cabinet, so the count is said twice; they came back four again from a brief (11:41), so
    // the cabinet is now 9 inches tall, too slim for a second row. Both pictures closed the desk end with a panel to the
    // floor and ran the back panel down to it although the words forbade it twice; a 120-inch counter with knee space needs
    // that support and hotel desk walls are built so, so the words now ask for it.
    boxes: (_, { desk_tv_wall: { w, d, h, top } }) => {
      const desk = Math.round(w * 0.4), tv = Math.round(w * 0.5)
      return [
        [0, d - 1, 0, w, 1, h], [0, 0, top - 1.5, w, d - 1, 1.5], [0, 0, 0, 1.5, d - 1, top - 1.5],
        [2, 1, top - 5.5, desk - 4, d - 3, 4], [w - tv - 1, 0, top - 10.5, tv, d - 1, 9],
      ]
    },
    words: (_, { desk_tv_wall: { w, d, h, top } }) => `A built-in hotel desk and TV wall, made to size and fixed to the wall on site: ONE long wall-hung counter ${w} inches long and ${d} inches deep, its top ${top} inches above the floor, fixed to the wall and resting at its LEFT end on ONE flat end panel of the same veneer that goes down to the floor: no legs, nothing else stands on the floor. The counter is a slim flat top about 1.5 inches thick. At the LEFT end is the desk: about ${Math.round(w * 0.4)} inches of the counter with open knee space below and one flush drawer about 4 inches tall hung under the top, and a small round cable grommet in the top near the back. At the RIGHT end, under the counter, one slim hung cabinet only about 9 inches tall and ${Math.round(w * 0.5)} inches wide with ONE row of exactly two flush drawers side by side, each about half its width (two drawers in all, not four, no second row), open floor below it. Behind the counter, ONE flat back panel fixed to the wall runs its full length, from the floor up to ${h} inches above the floor; above the cabinet it has one small rectangular cable opening near its centre for the TV wires, and a soft warm light strip hidden in a slim reveal along its top edge washes the wall above. No television, no chair, nothing on the counter. Drawers closed.`,
  },
  {
    key: 'entrance_wall', label: 'Entrance wall', builtIn: true,
    note: 'Open hanging bay with a luggage bench, a tall door for the safe, a pantry niche with a stone top and a mini fridge below',
    // Left to right: the open bay with the bench, the safe door, the pantry; one closed box across the top. First paid
    // picture (5 Dec 2026): the door and the pantry turned like a corner unit and the bench top came back slatted.
    boxes: (_, { entrance_wall: { w, d, h } }) => {
      const bay = Math.round(w * 0.43), door = Math.round(w * 0.21), niche = w - bay - door, box = h - 18, px = bay + door
      return [
        [0, d - 1, 18, bay, 1, box - 18], [0, 0, 0, 1, d, box], [1, 0, 0, bay - 1, d - 1, 18],
        [px, d - 1, 34, niche, 1, box - 34], [px, 1, 34 + (box - 34) / 2, niche - 1, d - 2, 1],
        [bay, 0, 0, door, d, box], [px, 0, 0, niche, d, 33], [px, 0, 33, niche, d, 1], [w - 1, 0, 34, 1, d, box - 34],
        [0, 0, box, w, d, 18],
      ]
    },
    words: (_, { entrance_wall: { w, d, h } }) => {
      const bay = Math.round(w * 0.43), door = Math.round(w * 0.21), niche = w - bay - door
      return `A built-in hotel entrance wall, made to size and fixed on site: ONE continuous panel unit ${w} inches wide, ${d} inches deep and ${h} inches high, standing straight against ONE flat wall, with three parts side by side in one straight line, their fronts flush in one plane and one straight line along the floor (not an L, not angled, no corner) under one closed box that runs across the full width at the top, about 18 inches tall, with THREE flat flush doors, one exactly above each of the three parts below. LEFT, ${bay} inches wide: an OPEN hanging bay with no doors and a slim back panel, one slim metal hanging rail across it about ${h - 26} inches above the floor (no clothes on it), and at the bottom of the bay a built-in luggage bench 18 inches high, as wide as the bay: its top is ONE flat solid wooden panel (not slats) with three or four thin metal strips set flush into it, running front to back, so suitcases slide without marking it, and a plain closed front below. MIDDLE, ${door} inches wide: ONE tall flat hinged door from the floor up to the top box, hiding the room safe and shelves, with one slim vertical recessed pull on its opening edge. RIGHT, ${niche} inches wide, the pantry: below, a closed cabinet 34 inches high with one flush drawer over one flat door that hides a mini fridge; on it a stone top about 1 inch thick, white marble with soft grey veining; above the stone, an OPEN niche up to the top box, lined in wood, with one wooden shelf about halfway up and a soft warm light strip hidden under that shelf. Slim vertical panels divide the parts; every front is flush, with crisp straight edges and narrow even shadow gaps. Doors and drawers closed, nothing on the bench, the stone or the shelf.`
    },
  },
]

/** Everything except the king bed, which is made from photographs and not from this list's words. */
export const ROOM_PIECES = PIECES.filter(p => p.key !== BED_PIECE)

// Owner, 5 Dec 2026 (plan step 2): the Business hotel edition has the beds, the built-in pieces and a few loose seats.
const BUSINESS_PIECES: readonly string[] = [BED_PIECE, 'bed_twin', 'bedside_wall', 'desk_tv_wall', 'entrance_wall', 'study_chair', 'lounge_chair', 'coffee_table_round']
const RESORT_PIECES = PIECES.filter(p => !p.builtIn)
/** An edition's pieces, in catalog order, the king bed first. The Resort edition has every free-standing piece. */
export const piecesFor = (edition: Edition): readonly Piece[] =>
  edition === 'business' ? BUSINESS_PIECES.map(k => PIECES.find(p => p.key === k)!) : RESORT_PIECES

/** The names of the pieces still without a locked picture, in catalog order. */
export const pendingPieces = (edition: Edition, locked: ReadonlySet<string>): string[] =>
  piecesFor(edition).filter(p => !locked.has(p.key)).map(p => p.label)

export const pieceOf = (key: unknown): Piece | undefined => PIECES.find(p => p.key === key)

/** A piece's size in inches as the screen shows it: "48 x 24 x 30", "Mattress 72 x 78", "24 across x 18". */
export function sizeText(piece: Piece, sizes: Sizes): string {
  const z = sizes[piece.key]
  if (piece.key === BED_PIECE) return `Mattress ${z.w} x ${z.l}`
  if (piece.key === 'bed_twin') return `Two mattresses ${z.w} x ${z.l}, one bedside between`
  if (z.dia !== undefined) return `${z.dia} across x ${z.h}`
  return `${z.w} x ${z.d} x ${z.h}${z.seat !== undefined ? `, seat height ${z.seat}` : ''}${z.top !== undefined ? `, top at ${z.top}` : ''}`
}

/** A bed set keeps the bed's tested camera; a single piece gets the one piece camera. */
export const cameraOf = (piece: Piece, boxes: readonly Box[]): Camera =>
  piece.bedSet ? { ...BED_CAMERA, lookAt: [Math.max(...boxes.map(b => b[0] + b[3])) / 2, 42, 15] } : pieceCamera(boxes)

// Owner, 3 Dec 2026: a chair turned away from the light came back with a dull front, so the front faces the light;
// then the pictures looked too bright and flat, so the light is a directional key with soft shade, not an even wash.
const PIECE_SHOT =
  'Professional studio catalogue photograph of this ONE piece alone. Seamless off-white studio background, soft directional key light from the upper left with a gentle fill from the right, so the piece shows natural light and shadow: the faces toward the light are lit, the faces turned away fall into soft shade, wood grain and upholstery keep their depth; not flat, not washed out, not over-bright, true mid-tone exposure, soft natural contact shadow on the floor, three-quarter view with the FRONT of the piece turned toward the light (the seat and backrest of a chair or sofa, the doors and drawers of a cabinet, the top of a table), so the front is well lit and never in dark shadow, camera at about chest height, real camera perspective with natural converging lines, 85 mm lens, the whole piece sharp, centred and fully inside the frame. It must read as a real photograph taken in a studio, not a 3D render: true fabric weave, fine open wood pores, soft light falloff across the floor. Nothing else in the picture: no props, no people, no text, no logo, no watermark. Photorealistic, natural colours.'

/** A built-in piece is shown fixed to a piece of wall, not floating in the studio. */
const BUILT_IN_SHOT = PIECE_SHOT.replace('this ONE piece alone. Seamless off-white studio background,',
  'this ONE built-in unit alone, fixed to a plain smooth off-white wall that runs a little past it on each side, above a plain pale floor,')

// Owner, 5 Dec 2026: business hotels buy panel furniture fixed to the wall; slim metal and built-in lights are allowed.
// Step 3 (5 Dec 2026): with a Business brief line, the line draws the fronts, panels, pulls, metal and lights; THE PIECE
// keeps every count and part. Without one the words are those of step 2.
const BUILT_IN_DESIGN = (look: string | null, own: string | null = null) =>
  `This belongs to the same hotel room collection as the bed set in IMAGE 1, in its Business hotel edition: built-in panel furniture, made to size and fixed to the wall on site. Copy from IMAGE 1 exactly the wood colour, its grain and its finish, used as veneered panels with crisp straight edges and narrow even shadow gaps between the fronts; where THE PIECE names a drawer or a door, its pull as on the bedside table in IMAGE 1, or a slim recessed pull. ${own ? `Its fronts, panels, edges, pulls, metal and lights follow THIS PIECE'S DESIGN below, flat or shallow in the panels; every count, opening and part THE PIECE names stays. A pattern goes only on the part THIS PIECE'S DESIGN puts it on; every other front, drawer and door is plain and flush. ${motifRule(own) || NOT_THE_MOTIF}` : 'The fronts are plain and flush: the bed\'s signature motif is not on it.'} No legs: it is fixed to the wall. A second material (stone, a slim metal rail or strip, a hidden light strip) only where THE PIECE${own ? ' or THIS PIECE\'S DESIGN' : ''} names it; it is never upholstered. Never add a drawer, door, pull, slot or cut-out that THE PIECE does not name. No carving, mouldings, visible screws or logo. It must be panel furniture a factory can make from veneered plywood with solid-wood edges and install on site.${own ? ` THIS PIECE'S DESIGN: ${own}` : ''}${look ? ` Its wood colour and finish follow the COLLECTION LOOK. COLLECTION LOOK: ${look}` : ''}`

const DESIGN =
  // Tuned on 13 paid pictures (3 Dec 2026). The first wording let the model add a brass line to almost every piece,
  // upholster a drawer front, round a cabinet's ends and put knobs on doors; each sentence below stops one of those.
  // The drawer rule once said "every drawer and door", and the model then gave a study chair, a luggage rack and the
  // coffee tables a drawer they do not have (3 Dec 2026): a drawer or pull now comes only where THE PIECE names one.
  'This belongs to the same hotel room collection as the bed set in IMAGE 1 and must look as if the same factory made it in the same batch. Copy from IMAGE 1 exactly: the wood colour, its grain and its finish; the plain straight frame with square corners and slightly eased edges; ONLY where THE PIECE above names a drawer or a door, the drawer front and its pull exactly as on the bedside table; and, ONLY on a seat, a back or loose cushions, the upholstery material and colour of the headboard. Every drawer front, door, top, shelf, leg and frame is wood. Never add a drawer, door, pull, slot or cut-out that THE PIECE does not name: a chair, bench, sofa, rack or table without a named drawer has none. No metal lines, no inlays, no knobs and no other handles. Do not invent carving, mouldings, visible screws or metal legs. It must be furniture a factory can build in solid wood and veneered plywood.'

// Owner, 4 Dec 2026: "New collection means new product range has to be made with respect to new bed design ... should
// not be same for all collections." With a theme, IMAGE 1 gives the wood and the upholstery, the theme gives the style;
// THE PIECE still gives every count, opening and named part (tuned on paid pictures), but no longer the style.
const THEMED_DESIGN = (theme: string) =>
  `This belongs to the same hotel room collection as the bed set in IMAGE 1 and must look as if the same factory made it in the same batch. Copy from IMAGE 1 exactly the wood colour, its grain and its finish, and, ONLY on a seat, a back or loose cushions, the upholstery material and colour of the headboard. Design everything else from the COLLECTION THEME below, so the piece is plainly of the same family as this bed and its bedside tables: its legs or base, edges, tops, pulls and any second material. Where THE PIECE names a style of leg, frame or edge (for example straight square legs), the THEME decides instead; every count, size, opening and part THE PIECE names stays, and so does any material it names (such as a marble top). Tables, cabinets, the wardrobe and racks are never upholstered. Never add a drawer, door, pull, slot or cut-out that THE PIECE does not name. No logo and no decoration the theme does not ask for. It must be furniture a factory can build. COLLECTION THEME: ${theme}`

// Owner, 4 Dec 2026: the study chair still came back as Trial 1's chair, because its tuned words describe a whole chair.
// When the range brief gives a seat its own design, THE PIECE says only what it must have and the brief draws the rest.
// Owner, 4 Dec, on the winged channel chair that followed: "Out of proportions. Too bulky ... lets not follow the complete
// design of headboard exactly in chair". So proportion comes first, and a seat takes at most one small bed element.
// Owner, 24 Dec 2026 (Saffron: rust runner, dark red sofa, mustard chair): the fabric is named, and nothing else that has a
// colour is sent with a seat: not the COLLECTION LOOK (its marble became the sofa) and not the factory photograph (its
// bedding became the chair). See takesPhoto.
const seatFabric = (fabric: string | null) => fabric
  ? `Every upholstered part is in ONE fabric: ${asSentence(fabric)} It is ${FABRIC_FROM_BED}: match its colour in IMAGE 1, no lighter, darker, redder or yellower. No other fabric and no other fabric colour, the same on every seat of this collection.`
  : `Every upholstered part is in ${FABRIC_FROM_BED}: that one fabric and no other, the same on every seat of this collection.`
const SEATED_DESIGN = (fabric: string | null, own: string) =>
  `This belongs to the same hotel room collection as the bed set in IMAGE 1 and must look as if the same factory made it in the same batch. Copy from IMAGE 1 exactly the wood colour, its grain and its finish. ${seatFabric(fabric)} THE PIECE above gives only its size and what it must have; build its whole design from THIS PIECE'S DESIGN below: its form, its frame, base and legs, how much of it is upholstered, its stitching, its arms and its back. PROPORTION FIRST: it must look like a well-proportioned, real piece of its own type, light and balanced, never bulky, with its lines aligned (the back in line with the back legs, the seat level, the legs evenly spaced and matching). Do not copy the bed's headboard into it: no headboard channels, wings or wrapped shell unless THIS PIECE'S DESIGN names that one element. A colour named in THIS PIECE'S DESIGN is that of its wood, cane or other hard part, never of the fabric. Never add a drawer or a pull. No logo and no decoration the design does not ask for. It must be furniture a factory can build and sturdy enough for a hotel. ${CRAFT} THIS PIECE'S DESIGN: ${own}`

// Owner, 5 Dec 2026: the coffee tables and the TV unit take a family too, and then every other table and cabinet. Like a seat, THE PIECE then gives only what
// it must have (size, storage, no drawer) and the brief line draws the rest; unlike a seat, nothing is upholstered.
const CASE_DESIGN = (look: string | null, own: string) =>
  `This belongs to the same hotel room collection as the bed set in IMAGE 1 and must look as if the same factory made it in the same batch. Copy from IMAGE 1 exactly the wood colour, its grain and its finish. THE PIECE above gives its size and the parts it must have, and every count, opening and part it names stays; build its form, base or legs, ends, edges and fronts from THIS PIECE'S DESIGN below. PROPORTION FIRST: a well-proportioned, real piece of its own type with its lines aligned. LIGHT AND SLIM: a thin top and as little wood as the design needs, never heavy or chunky; any panel, block or drum base is set well in under the top. It is never upholstered, and it has stone only where THE PIECE allows it and THIS PIECE'S DESIGN names it. ${OWN_DETAILS_ONLY} ${motifRule(own) || NOT_THE_MOTIF}${look ? ' Its wood colour and finish follow the COLLECTION LOOK.' : ''} Never add a drawer, door or opening that THE PIECE does not name; a pull, groove, slot or cut-out only where THE PIECE or THIS PIECE'S DESIGN names it. No logo and no decoration the design does not ask for. It must be furniture a factory can build and sturdy enough for a hotel. ${CRAFT} THIS PIECE'S DESIGN: ${own}${look ? ` COLLECTION LOOK: ${look}` : ''}`

/**
 * A room piece, made from the LOCKED bed. The images sent with it are: the locked bed picture, then a photograph
 * of the real bed when there is one and the piece takes it (takesPhoto), then the piece's size guide LAST. Without a theme the words are the tested ones;
 * with a plain theme of before (no brief lines) they are exactly the words of 4 Dec 2026.
 */
// Owner, 24 Dec 2026: the same top as the king bed's, never fabric. Told "stone or wood", the twin beds gave a wooden top in black stone.
const TOP_AS_SHOWN =
  'Look at the top of the bedside table in IMAGE 1 and make this one identical: where it is wood, the top is that same wood with its grain, and no stone; where it is stone, it is that same stone in the same colour. It is a hard top, never padded and never covered in fabric or leather.'

// Owner, 19 Dec 2026: "bedside generated is different then what is shown in the image of bed with bedside ... first we
// have to lock bed and bedside". The locked bed picture holds the bedside; this picture only copies it. With the brief's
// words here too, the words won over the picture (Fern: a plain cube beside the bed, turned legs when shown alone).
export const BEDSIDE_COPY =
  'This is the bedside table of the bed set in IMAGE 1, shown alone: the very same table and no other design. Copy from IMAGE 1 exactly its form, its top, its drawer front, its pull, its legs or base, its shelf or niche, its edges, every material, and the wood colour, its grain and its finish. Do not redesign or improve it, and add no part, moulding, handle, metal, stone or decoration that the bedside table in IMAGE 1 does not have. It is never upholstered. ' + TOP_AS_SHOWN + ' No logo. It must be furniture a factory can build.'

// Owner, 24 Dec 2026: the twin beds took the green marble of the COLLECTION LOOK for a bedside top that is terracotta on the
// king bed. Everything in a twin set is in IMAGE 1, so no words about the collection go with it.
// Saffron, 24 Dec 2026: one canopy was stretched over both beds with a corner post missing. Said only when the brief names a
// canopy: naming it for every bed could put one on a bed that has none.
const CANOPY = /\b(canopy|canopies|four-?\s?poster)\b/i
/** One long headboard cannot stand between the posts of two canopies, so a canopy set always has a headboard on each bed. */
export const twinHeadboard = (headboard: Headboard, brief: string | null): Headboard => CANOPY.test(brief ?? '') ? 'bed' : headboard
const TWIN_CANOPY =
  'EACH bed has its own complete canopy like the bed in IMAGE 1, only narrower: FOUR full-height posts, one at each corner of that bed, every post standing on the floor, joined at the top by four rails. That is eight posts in the picture, all visible, or hidden only where something stands in front of them. No canopy corner without a post under it, no post that stops in the air, and no canopy or rail shared by the two beds. The grey block model does not show the canopies.'
const twinCopy = (canopy: boolean) =>
  'This is the twin version of the bed set in IMAGE 1, made by the same factory in the same batch: no new design. Copy from IMAGE 1 exactly the headboard design, the base, the legs, every material, and the wood colour, its grain and its finish. The foot end and the long sides of each bed are those of the bed in IMAGE 1, the same boards in the same material: a plain wood board stays plain wood. ' + (canopy ? TWIN_CANOPY + ' ' : '') + 'BEDSIDE TABLES: exactly ONE in the whole picture, against the wall in the gap between the two beds, where the block model shows it. IMAGE 1 has two, one on each outer side of the king bed: do NOT copy those places. The outer side of the left bed and the outer side of the right bed are empty floor. That one bedside table is the very same table as in IMAGE 1: the same form, top, edge, drawer front, pull, legs or base, shelf or niche, and its top in the same material and colour. ' + TOP_AS_SHOWN + ' Add no part, moulding, handle, metal, stone or decoration that IMAGE 1 does not have. No logo. It must be furniture a factory can build.'

const isSeat = (piece: Piece) => (SEATING as readonly string[]).includes(piece.key)

/**
 * Whether the factory photograph of the real bed goes with this piece. Not with a seat or the twin beds: the bedding in
 * the photograph gave them its colour (Saffron, 23-24 Dec 2026). The locked bed in IMAGE 1 has the wood.
 */
export const takesPhoto = (piece: Piece): boolean => !isSeat(piece) && !piece.bedSet

export function piecePrompt(piece: Piece, headboard: Headboard, hasPhoto: boolean, sizes: Sizes, brief: string | null = null): string {
  const guide = hasPhoto ? 3 : 2
  const look = briefLook(brief)
  const own = briefLine(brief, piece.key)
  const designed = !!(own && piece.must)
  const seat = isSeat(piece)
  const fabric = briefFabric(brief)
  const theme = [look, own && `THIS PIECE: ${own}`].filter(Boolean).join(' ') || null
  return [
    piece.bedSet ? `Create a professional studio catalogue photograph of ONE twin hotel bed set. ${SHOT}` : piece.builtIn ? BUILT_IN_SHOT : PIECE_SHOT,
    `THE PIECE: ${designed ? piece.must!(sizes, own!) : piece.words(headboard, sizes, !!theme)}`,
    `DESIGN: ${piece.builtIn ? BUILT_IN_DESIGN(look && lookFor(look, own ?? '', STONE_TOPS.includes(piece.key)), own) : designed ? seat ? SEATED_DESIGN(fabric, own!) : CASE_DESIGN(look && lookFor(look, own!, STONE_TOPS.includes(piece.key)), own!) : theme ? piece.key === 'bedside' ? BEDSIDE_COPY : piece.bedSet ? twinCopy(CANOPY.test(brief ?? '')) : THEMED_DESIGN(theme) : DESIGN}`,
    seat && !designed && fabric ? seatFabric(fabric) : '',
    hasPhoto ? 'IMAGE 2 is a factory photograph of the real bed, for the true wood colour and materials only; ignore its surroundings and its camera angle.' : '',
    `SIZE: IMAGE ${guide} is a grey block model with the true proportions${piece.bedSet ? ', the layout and the camera angle' : ''}: match its overall width to depth to height relationship. It shows the outer size only, not the design.${piece.guide ? ` ${piece.guide}` : ''} Do not show any grey blocks.`,
  ].filter(Boolean).join(' ')
}
