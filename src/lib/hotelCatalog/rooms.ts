// Hotel Catalog, step 3: the room pictures. A room picture places the LOCKED pieces of a collection in a hotel
// guest room, in one of two looks (Business hotel, Resort) and one of two views. Client-safe and pure.
//
// WHY LOCKED PIECES ONLY: the same piece asked for twice drifts (proved 2 Dec 2026), so a piece is approved once and
// that one picture is the reference everywhere it appears. A piece that is not locked is left out of the room.
//
// WHY TWO VIEWS (owner decision, 3 Dec 2026): one picture cannot show 13 pieces. The bed wall shows the bed, the
// bench, the lounge chair, the round coffee table and the study table and chair; the TV wall shows the TV unit, the
// luggage rack, the pantry unit, the wardrobe, the sofa and the coffee table. Every piece appears in a room.
//
// A room picture is stored like any other picture, with the room's key in hotel_catalog_pictures.piece, so it has
// versions, "Change this" and a lock of its own without another table.

import { asSentence, BED_PIECE } from './catalog'
import { pieceOf } from './pieces'
import { outerSize } from './sizeGuide'
import type { SizeGroup, Sizes } from './sizes'

export type RoomBed = 'king' | 'twin'
export const ROOM_BEDS: readonly RoomBed[] = ['king', 'twin']
export const TWIN_PIECE = 'bed_twin'

export type Room = {
  key: string
  label: string
  look: 'business' | 'resort'
  /** 'bed' looks at the bed wall (the bed is in the picture); 'tv' looks at the wall opposite the bed. */
  view: 'bed' | 'tv'
}

export const ROOMS: readonly Room[] = [
  { key: 'room_business_bed', label: 'Business hotel: bed wall', look: 'business', view: 'bed' },
  { key: 'room_business_tv', label: 'Business hotel: TV wall', look: 'business', view: 'tv' },
  { key: 'room_resort_bed', label: 'Resort: bed wall', look: 'resort', view: 'bed' },
  { key: 'room_resort_tv', label: 'Resort: TV wall', look: 'resort', view: 'tv' },
]

export const roomOf = (key: unknown): Room | undefined => ROOMS.find(r => r.key === key)

type Place = { piece: string; where: string; /** Placed only together with this piece. */ needs?: string }

/** Where each piece stands, in the order its picture is sent. The same for both looks. */
export const PLACES: Record<Room['view'], readonly Place[]> = {
  bed: [
    { piece: 'bench', where: 'stands at the foot of the bed, parallel to it' },
    { piece: 'lounge_chair', where: 'stands in the corner by the window, angled toward the bed' },
    { piece: 'coffee_table_round', where: 'stands beside the lounge chair', needs: 'lounge_chair' },
    { piece: 'study_table', where: 'stands against the side wall near the window' },
    { piece: 'study_chair', where: 'is pushed in at the study table', needs: 'study_table' },
  ],
  tv: [
    { piece: 'tv_unit', where: 'stands centred against the wall, under a slim flat television that hangs on the wall' },
    { piece: 'luggage_rack', where: 'stands against the same wall, to the left of the TV unit' },
    { piece: 'pantry_unit', where: 'stands against the same wall, to the right of the TV unit' },
    { piece: 'wardrobe', where: 'stands at the far left end of that wall, by the entrance' },
    { piece: 'sofa', where: 'stands by the window on the right, facing into the room' },
    { piece: 'coffee_table', where: 'stands in front of the sofa', needs: 'sofa' },
  ],
}

/** Why this room cannot be made yet, or null. `locked` holds the key of every piece with a locked version. */
export function roomProblem(room: Room, bed: RoomBed, locked: ReadonlySet<string>): string | null {
  if (!locked.has(BED_PIECE)) return 'Lock the king bed first. A room is built from the locked pieces.'
  if (room.view === 'bed' && bed === 'twin' && !locked.has(TWIN_PIECE)) return 'Lock the twin beds first, or choose the king bed.'
  if (room.view === 'tv' && !locked.has('tv_unit')) return 'Lock the TV unit first. The TV wall is built around it.'
  return null
}

/** The pieces this room will show, in the order their pictures are sent (IMAGE 1, IMAGE 2, ...). */
export function roomPieces(room: Room, bed: RoomBed, locked: ReadonlySet<string>): string[] {
  const placed = PLACES[room.view]
    .filter(p => locked.has(p.piece) && (!p.needs || locked.has(p.needs)))
    .map(p => p.piece)
  return room.view === 'bed' ? [bed === 'twin' ? TWIN_PIECE : BED_PIECE, ...placed] : placed
}

const LOOKS: Record<Room['look'], { hotel: string; room: string; styling: string }> = {
  business: {
    hotel: 'a guest room in a premium five-star business hotel',
    room: 'The room: about 14 feet wide, calm warm off-white walls, a full-height window with sheer white curtains and warm grey drapes, soft daylight and a softly blurred city view, fitted carpet in a muted warm grey with a very subtle texture.',
    styling: 'Keep the styling restrained and realistic: at most one slim floor lamp and one small framed abstract print, no clutter.',
  },
  resort: {
    hotel: 'a guest room in a premium five-star beach resort',
    room: 'The room: about 15 feet wide, smooth warm-white plaster walls, a wide sliding glass door with sheer white linen curtains that opens to a softly blurred view of palm trees and the sea, bright soft daylight, a floor of large honed beige stone tiles.',
    styling: 'Keep the styling restrained and realistic: one flat woven jute rug, at most one large potted palm and one slim floor lamp, no clutter.',
  },
}

const CAMERA: Record<Room['view'], string> = {
  bed: 'Camera at eye level, about 4.5 feet high, 24 mm lens, vertical lines straight, looking from the foot-end corner of the room toward the bed wall with the window on the left, so the whole bed set and every piece listed is fully visible. A slim reading light is fixed to the wall at each side of the bed.',
  // Tuned on paid pictures (3 Dec 2026): told only that the bed is "not in the picture", the model still drew the
  // foot of a bed of its own design in the foreground, and once a built-in cupboard beside our wardrobe.
  tv: 'Camera at eye level, about 4.5 feet high, 24 mm lens, vertical lines straight, looking straight at the wall opposite the bed, with the window on the right, so every piece listed is fully visible. The photographer stands at the foot of the bed with their back to it: the bed is behind the camera and is NOT in the picture. Show no bed, no mattress, no bed linen and no bedside table anywhere, not even at the edge of the frame; the foreground is open floor. No built-in cupboard, no alcove with a second wardrobe.',
}

const BEDS: Record<string, (m: SizeGroup) => string> = {
  [BED_PIECE]: m => `the king bed set (the bed with its headboard and one bedside table on each side; the mattress is ${m.w} inches wide and ${m.l} inches long) and it stands centred against the main wall, made up exactly as in IMAGE 1`,
  [TWIN_PIECE]: m => `the twin bed set (two single beds with one bedside table between them; each mattress is ${m.w} inches wide and ${m.l} inches long) and it stands centred against the main wall, made up exactly as in IMAGE 1`,
}

/** "IMAGE 3 is the study table (48 inches wide, 24 deep and 30 high) and it stands ...". */
function line(view: Room['view'], key: string, n: number, sizes: Sizes): string {
  if (BEDS[key]) return `IMAGE ${n} is ${BEDS[key](sizes[key])}.`
  const piece = pieceOf(key)!
  const [w, d, h] = outerSize(piece.boxes('wide', sizes))
  const where = PLACES[view].find(p => p.piece === key)!.where
  return `IMAGE ${n} is the ${piece.label.toLowerCase()} (${w} inches wide, ${d} deep and ${h} high) and it ${where}.`
}

/**
 * The words for a room picture. `pieces` is roomPieces(): the pictures are sent in exactly that order.
 * `sizesOf` gives the sizes each locked piece was MADE at, so the words describe the pictures that are sent.
 */
export function roomPrompt(room: Room, pieces: readonly string[], sizesOf: (piece: string) => Sizes): string {
  const look = LOOKS[room.look]
  return [
    `Photorealistic interior photograph of ${look.hotel}, as shot by a professional architectural photographer for the hotel's brochure.`,
    `Furnish the room with exactly these ${pieces.length === 1 ? 'one furniture piece' : `${pieces.length} furniture pieces`} and NO other furniture. Each reference image shows one piece on a plain studio background: take only the piece and keep it the same product, without changing its design, its proportions, its wood colour and grain, its drawer pulls or its upholstery.`,
    ...pieces.map((key, i) => line(room.view, key, i + 1, sizesOf(key))),
    'Every piece is at its true size relative to the others and to the room; a door in this room would be 84 inches high. Every wooden part of every piece keeps the wood colour of its reference image: no piece is lighter or paler than the others.',
    look.room,
    CAMERA[room.view],
    look.styling,
    'Natural daylight balanced with warm lamp light, soft realistic shadows, true-to-life materials. It must read as a real photograph, not a 3D render. No people, no text, no logo, no watermark.',
  ].join(' ')
}

/** Ready-made changes for a room picture. Both were run on paid pictures (3 Dec 2026) and changed only that. */
export const ROOM_CHANGE_CHIPS = [
  'Remove the bed at the bottom of the picture.',
  'Remove the framed picture from the wall.',
] as const

/** "Change this" on a room picture: the current picture is the only image sent. */
export function roomChangePrompt(instruction: string): string {
  return [
    'IMAGE 1 is the current photograph of a hotel guest room.',
    `Make ONLY this change to it: ${asSentence(instruction)}`,
    'Keep everything else exactly as it is in IMAGE 1: every piece of furniture with its design, proportions, wood colour and upholstery, where each piece stands, the room, the camera angle, the framing and the lighting.',
    'No people, no text, no logo, no watermark. Photorealistic, natural colours.',
  ].join(' ')
}
