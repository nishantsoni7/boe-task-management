// Hotel Catalog, step 2: the room pieces. One list holds, for every piece, its name, its true size (the grey block
// model drawn from it) and the fixed words that describe how it is built. Client-safe and pure.
//
// WHY ONE LIST: staff never write a prompt, and the catalog must look like one catalog. Every room piece is asked
// for with the same design words (copy the LOCKED bed), the same shot and its own size guide, so the only thing
// that differs between two pieces is the piece.
//
// Sizes are the owner's (2 Dec 2026), width x depth x height in inches. Where he gave only a seat height or a
// length, the rest is a usual hotel size and is marked "assumed" below.

import { BED_PIECE, SHOT } from './catalog'
import { BED_CAMERA, bedKingBoxes, pieceCamera, type Box, type Camera, type Headboard } from './sizeGuide'

export type Piece = {
  key: string
  label: string
  /** Shown under the piece's name. */
  size: string
  /** A bed set: asks the headboard question, keeps the bed's camera and shot. */
  bedSet?: true
  boxes: (headboard: Headboard) => Box[]
  /** How the piece is built. Says nothing about wood, colour or upholstery: those come from the locked bed. */
  words: (headboard: Headboard) => string
}

const legs = (w: number, d: number, h: number, t = 2): Box[] => [
  [1, 1, 0, t, t, h], [w - 1 - t, 1, 0, t, t, h], [1, d - 1 - t, 0, t, t, h], [w - 1 - t, d - 1 - t, 0, t, t, h],
]

export const PIECES: readonly Piece[] = [
  {
    key: BED_PIECE, label: 'King bed', size: 'Mattress 72 x 78', bedSet: true,
    boxes: bedKingBoxes,
    words: () => '', // the king bed is made from photographs of the real bed: bedPrompt in catalog.ts
  },
  {
    // Two 46 x 82 bases with a 42 x 78 mattress each (assumed single size) and one bedside table between them.
    key: 'bed_twin', label: 'Twin beds', size: 'Two mattresses 42 x 78, one bedside between', bedSet: true,
    boxes: headboard => [
      ...(headboard === 'wide'
        ? [[0, 82, 0, 112, 3, 44] as const]
        : [[0, 82, 0, 46, 3, 44] as const, [66, 82, 0, 46, 3, 44] as const]),
      [0, 0, 0, 46, 82, 12], [66, 0, 0, 46, 82, 12],
      [2, 2, 12, 42, 78, 10], [68, 2, 12, 42, 78, 10],
      [47, 64, 0, 18, 18, 20],
    ],
    words: headboard => [
      'A twin hotel bed set: TWO single beds side by side, each built exactly like the bed in IMAGE 1 but narrower, with ONE bedside table standing on the floor between them and none at the outer sides.',
      'Each bed carries a single mattress 42 inches wide, 78 inches long and 10 inches thick, made up exactly like the bed in IMAGE 1: the same linen, one pillow, one lumbar cushion and a runner across the foot.',
      'The bedside table is the same bedside table as in IMAGE 1.',
      headboard === 'wide'
        ? 'ONE continuous headboard runs behind both beds and the bedside table.'
        : 'Each bed has its own headboard, only as wide as that bed; the wall shows between them above the bedside table.',
    ].join(' '),
  },
  {
    key: 'bedside', label: 'Bedside table', size: '18 x 18 x 20',
    boxes: () => [[0, 0, 0, 18, 18, 20]],
    // Part for part: with only "exactly the bedside table in IMAGE 1" the design words turned it into a table on legs.
    words: () => 'A bedside table, 18 inches wide, 18 inches deep, 20 inches high, shown alone: copy the bedside table that stands beside the bed in IMAGE 1 part for part. A simple cube that stands on the floor, with one flush drawer at the top that has a small recessed finger pull, and an open niche below. No legs and no extra shelf unless the one in IMAGE 1 has them.',
  },
  {
    key: 'study_table', label: 'Study table', size: '48 x 24 x 30',
    boxes: () => [[0, 0, 28.5, 48, 24, 1.5], ...legs(48, 24, 28.5), [3, 2, 24.5, 42, 20, 4]],
    words: () => 'A hotel study table (writing desk), 48 inches wide, 24 inches deep, 30 inches high. A flat top panel about 1.5 inches thick. Four straight square solid-wood legs about 2 inches thick with eased edges, one at each corner. A slim apron under the top with one flush drawer in the centre. A small round cable grommet sits in the top near the back right corner. Open knee space below, no shelf, no stretcher.',
  },
  {
    // The owner gave the seat height; 18 wide x 20 deep x 33 high is assumed.
    key: 'study_chair', label: 'Study chair', size: 'Seat height 18',
    boxes: () => [[0, 0, 14, 18, 18, 4], [0, 18, 14, 18, 2, 19], [0, 0, 0, 2, 2, 14], [16, 0, 0, 2, 2, 14], [0, 18, 0, 2, 2, 14], [16, 18, 0, 2, 2, 14]],
    words: () => 'A hotel study chair with a seat height of 18 inches, about 18 inches wide, 20 inches deep and 33 inches high. A solid-wood frame with four straight square legs with eased edges and no arms. A fixed upholstered seat pad and a slightly reclined upholstered back panel. The block model shows the outer size and the seat height only.',
  },
  {
    key: 'wardrobe', label: 'Wardrobe', size: '36 x 22 x 72',
    boxes: () => [[0, 0, 0, 36, 22, 4], [0, 0, 4, 36, 22, 68]],
    words: () => 'A hotel wardrobe, 36 inches wide, 22 inches deep, 72 inches high. A plain tall carcass. Two full-height flat doors with calm vertical veneer grain that meet at the centre, each with a slim recessed vertical finger pull instead of a handle. The carcass stands on a slightly recessed closed plinth about 4 inches high. Doors closed.',
  },
  {
    // The owner gave the seat height; 28 wide x 30 deep x 30 high is assumed.
    key: 'lounge_chair', label: 'Lounge chair', size: 'Seat height 17',
    boxes: () => [[3, 0, 10, 22, 24, 7], [3, 24, 10, 22, 6, 20], [0, 0, 0, 3, 30, 23], [25, 0, 0, 3, 30, 23]],
    words: () => 'A hotel lounge chair with a seat height of 17 inches, about 28 inches wide, 30 inches deep and 30 inches high. An exposed solid-wood frame, four straight square legs with eased edges, and open sides with a flat wooden armrest on each side. A thick loose seat cushion and a loose back cushion with neat piped edges. The block model shows the outer size and the seat height only; the arms are open frames, not solid slabs.',
  },
  {
    key: 'coffee_table', label: 'Coffee table', size: '40 x 24 x 18',
    boxes: () => [[0, 0, 16.5, 40, 24, 1.5], ...legs(40, 24, 16.5)],
    words: () => 'A rectangular hotel coffee table, 40 inches wide, 24 inches deep, 18 inches high. A flat top panel about 1.5 inches thick, four straight square solid-wood legs with eased edges, one at each corner, and a slim apron under the top. No shelf, no drawer, nothing on the table.',
  },
  {
    key: 'coffee_table_round', label: 'Round coffee table', size: '24 across x 18',
    boxes: () => [[0, 0, 16.5, 24, 24, 1.5], [4, 4, 0, 2, 2, 16.5], [18, 4, 0, 2, 2, 16.5], [4, 18, 0, 2, 2, 16.5], [18, 18, 0, 2, 2, 16.5]],
    words: () => 'A ROUND hotel coffee table: a circular top 24 inches in diameter and about 1.5 inches thick, 18 inches high, on four straight square solid-wood legs with eased edges, set in from the edge and joined by a slim apron. The block model shows only the overall width and height: the top is a circle, not a square. Nothing on the table.',
  },
  {
    key: 'bench', label: 'Bench', size: '60 x 18 x 18',
    boxes: () => [[0, 0, 14, 60, 18, 4], ...legs(60, 18, 14)],
    words: () => 'A hotel bed-end bench, 60 inches wide, 18 inches deep, 18 inches high. A solid-wood frame with four straight square legs with eased edges and a slim apron, and a fixed upholstered seat pad about 4 inches thick across the whole top. No back, no arms.',
  },
  {
    key: 'luggage_rack', label: 'Luggage rack', size: '30 x 18 x 24',
    boxes: () => [[0, 0, 20, 30, 18, 2], [0, 16, 22, 30, 2, 2], [2, 2, 5, 26, 14, 1.5], ...legs(30, 18, 20)],
    words: () => 'A hotel luggage rack, 30 inches wide, 18 inches deep, 24 inches high. A solid-wood frame with four straight square legs with eased edges. The top is made of evenly spaced flat wooden slats that run from front to back, with one low rail along the back that keeps a suitcase off the wall. One flat shelf near the floor for shoes. No drawers, no doors, no luggage on it.',
  },
  {
    // The owner gave the parts (mini fridge below, one drawer, marble top); 24 x 22 x 34 is assumed.
    key: 'pantry_unit', label: 'Pantry unit', size: 'Mini fridge below, one drawer, marble top',
    boxes: () => [[1, 1, 0, 22, 20, 3], [0, 0, 3, 24, 22, 30], [0, 0, 33, 24, 22, 1]],
    words: () => 'A hotel pantry unit (minibar cabinet), 24 inches wide, 22 inches deep, 34 inches high. A plain carcass on a slightly recessed closed plinth. At the top, one flush drawer across the full width. Below it, one flat door that hides a mini fridge. The top surface is a slab of white marble with soft grey veining, about 1 inch thick. Door and drawer closed, nothing on the top.',
  },
  {
    key: 'tv_unit', label: 'TV unit', size: '48 x 16 x 24',
    boxes: () => [[1, 1, 0, 46, 14, 3], [0, 0, 3, 48, 16, 21]],
    words: () => 'A low hotel TV unit, 48 inches wide, 16 inches deep, 24 inches high. A plain carcass on a slightly recessed closed plinth. One flat door at the left end and one flat door at the right end, each about 14 inches wide; the middle between them is open, with one fixed shelf that makes two open compartments, one above the other. Doors closed. No television, nothing on or in the unit.',
  },
  {
    // The owner gave the length; 32 deep x 32 high with a 17 inch seat is assumed. A sofa-cum-bed looks the same closed.
    key: 'sofa', label: 'Sofa', size: '60 long',
    boxes: () => [[5, 0, 9, 50, 26, 8], [5, 26, 9, 50, 6, 23], [0, 0, 0, 5, 32, 24], [55, 0, 0, 5, 32, 24]],
    words: () => 'A hotel two-seater sofa, 60 inches wide, about 32 inches deep and 32 inches high, with a seat height of 17 inches. An exposed solid-wood base frame on four short straight square legs, with an arm at each side. Two loose seat cushions and two loose back cushions with neat piped edges. No drawer and no pull in the base, no scatter cushions. The block model shows the outer size and the seat height only.',
  },
]

/** Everything except the king bed, which is made from photographs and not from this list's words. */
export const ROOM_PIECES = PIECES.filter(p => p.key !== BED_PIECE)

export const pieceOf = (key: unknown): Piece | undefined => PIECES.find(p => p.key === key)

/** A bed set keeps the bed's tested camera; a single piece gets the one piece camera. */
export const cameraOf = (piece: Piece, boxes: readonly Box[]): Camera =>
  piece.bedSet ? { ...BED_CAMERA, lookAt: [Math.max(...boxes.map(b => b[0] + b[3])) / 2, 42, 15] } : pieceCamera(boxes)

const PIECE_SHOT =
  'Professional studio catalogue photograph of this ONE piece alone. Seamless off-white studio background, soft diffused light from the upper left, soft natural contact shadow on the floor, three-quarter view, camera at about chest height, real camera perspective with natural converging lines, 85 mm lens, the whole piece sharp, centred and fully inside the frame. It must read as a real photograph taken in a studio, not a 3D render: true fabric weave, fine open wood pores, soft light falloff across the floor. Nothing else in the picture: no props, no people, no text, no logo, no watermark. Photorealistic, natural colours.'

const DESIGN =
  // Tuned on 13 paid pictures (3 Dec 2026). The first wording let the model add a brass line to almost every piece,
  // upholster a drawer front, round a cabinet's ends and put knobs on doors; each sentence below stops one of those.
  'This belongs to the same hotel room collection as the bed set in IMAGE 1 and must look as if the same factory made it in the same batch. Copy from IMAGE 1 exactly: the wood colour, its grain and its finish; the plain straight frame with square corners and slightly eased edges; the drawer front and its pull exactly as on the bedside table, used on every drawer and door of this piece; and, ONLY on a seat, a back or loose cushions, the upholstery material and colour of the headboard. Every drawer front, door, top, shelf, leg and frame is wood. No metal lines, no inlays, no knobs and no other handles. Do not invent carving, mouldings, visible screws or metal legs. It must be furniture a factory can build in solid wood and veneered plywood.'

/**
 * A room piece, made from the LOCKED bed. The images sent with it are: the locked bed picture, then a photograph
 * of the real bed when there is one, then the piece's size guide LAST.
 */
export function piecePrompt(piece: Piece, headboard: Headboard, hasPhoto: boolean): string {
  const guide = hasPhoto ? 3 : 2
  return [
    piece.bedSet ? `Create a professional studio catalogue photograph of ONE twin hotel bed set. ${SHOT}` : PIECE_SHOT,
    `THE PIECE: ${piece.words(headboard)}`,
    `DESIGN: ${DESIGN}`,
    hasPhoto ? 'IMAGE 2 is a factory photograph of the real bed, for the true wood colour and materials only; ignore its surroundings and its camera angle.' : '',
    `SIZE: IMAGE ${guide} is a grey block model with the true proportions${piece.bedSet ? ', the layout and the camera angle' : ''}: match its overall width to depth to height relationship. It shows the outer size only, not the design. Do not show any grey blocks.`,
  ].filter(Boolean).join(' ')
}
