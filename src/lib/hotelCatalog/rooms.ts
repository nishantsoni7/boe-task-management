// Hotel Catalog, step 3: the room pictures. A room picture places the LOCKED pieces of a collection in a hotel
// guest room, in one of two looks (Business hotel, Resort) and one of two views. Client-safe and pure.
//
// WHY LOCKED PIECES ONLY: the same piece asked for twice drifts (proved 2 Dec 2026), so a piece is approved once and
// that one picture is the reference everywhere it appears. A piece that is not locked is left out of the room.
//
// WHY THESE TWO VIEWS (owner, 4 Dec 2026): the first room pictures looked staged (every piece lined up on one wall,
// seen straight on). The room is now laid out as in 24 real 4-5 star rooms studied that day, and shot from two
// angles of that one room. The BED HERO is the featured picture and the catalog's cover: the bed set is what sells
// the room set, and it makes each collection look different. The ENTRANCE SIDE shows the TV wall and the entrance.
// Every piece appears in one of the two. Both were proved on paid pictures that day.
//
// HOW THE WORDS ARE WRITTEN (learned on those pictures): the room is described once, with names for its walls, and
// every left and right is said from the camera. Our pieces are sent as pictures with no room photo: given a finished
// room photo to furnish, the model kept much of that photo's own furniture.
//
// A room picture is stored like any other picture, with the room's key in hotel_catalog_pictures.piece, so it has
// versions, "Change this" and a lock of its own without another table. The keys changed on 4 Dec 2026 (owner: start
// fresh), so the earlier bed wall and TV wall pictures no longer show; their rows are kept.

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
  /** 'hero' features the bed set (the catalog cover); 'entrance' looks back at the TV wall and the entrance. */
  view: 'hero' | 'entrance'
}

/** In this order on the page and in the PDF. The first locked hero is the PDF cover: Resort first (owner, 4 Dec). */
export const ROOMS: readonly Room[] = [
  { key: 'room_resort_hero', label: 'Resort: bed (featured)', look: 'resort', view: 'hero' },
  { key: 'room_resort_entrance', label: 'Resort: entrance side', look: 'resort', view: 'entrance' },
  { key: 'room_business_hero', label: 'Business hotel: bed (featured)', look: 'business', view: 'hero' },
  { key: 'room_business_entrance', label: 'Business hotel: entrance side', look: 'business', view: 'entrance' },
]

export const roomOf = (key: unknown): Room | undefined => ROOMS.find(r => r.key === key)

type Place = { piece: string; where: string; /** Placed only together with this piece. */ needs?: string }

/** Where each piece stands, in the order its picture is sent after the bed. The same for both looks. */
export const PLACES: Record<Room['view'], readonly Place[]> = {
  hero: [
    { piece: 'bench', where: 'stands at the foot of the bed, parallel to it and a hand’s width from it' },
    { piece: 'sofa', where: 'stands at the WINDOW END with its back to the window, on the TV WALL half of it, facing into the room' },
    { piece: 'coffee_table', where: 'stands in front of the sofa, parallel to it and 18 inches from its seat', needs: 'sofa' },
    { piece: 'lounge_chair', where: 'stands in the corner where the WINDOW END meets the BED WALL, angled toward the room' },
    { piece: 'coffee_table_round', where: 'stands beside the lounge chair', needs: 'lounge_chair' },
  ],
  // Owner, 4 Dec 2026, rating the first version 6 of 10: "the products look like they are kept in a line like a
  // showroom". As in the real rooms studied, only the TV unit and the desk are on the TV wall; the wardrobe and the
  // luggage rack are in the entry corridor and the pantry unit faces the room beside the corridor's mouth. Then, rated
  // 7.5 (wardrobe only seen side-on in the corridor): the wardrobe faces the room beside the corridor's mouth, and the
  // pantry unit and luggage rack stand inside the corridor.
  entrance: [
    { piece: 'tv_unit', where: 'stands on the TV WALL, exactly opposite the foot of the bed and centred on it, under a 55-inch television (as wide as the unit) hung on the wall with its centre 45 inches above the floor, screen off and black' },
    { piece: 'study_table', where: 'stands on the TV WALL between the TV unit and the WINDOW END, its back to the wall, with a slim desk lamp and a closed notebook on it' },
    { piece: 'study_chair', where: 'is pulled out from the study table and turned about 30 degrees toward the room, as if just used', needs: 'study_table' },
    { piece: 'pantry_unit', where: 'stands just INSIDE the mouth of the entry corridor against its TV WALL side, its front facing across the corridor, with a small coffee machine and two cups on a wooden tray on its top' },
    { piece: 'wardrobe', where: 'stands against the stretch of plain ENTRANCE WALL between the washroom glass and the corridor mouth, its two doors facing into the room toward the bed, fully visible' },
    { piece: 'luggage_rack', where: 'stands INSIDE the entry corridor beyond the pantry unit, against the same side, with a closed suitcase on it' },
  ],
}

/** Why this room cannot be made yet, or null. `locked` holds the key of every piece with a locked version. */
export function roomProblem(room: Room, bed: RoomBed, locked: ReadonlySet<string>): string | null {
  if (!locked.has(BED_PIECE)) return 'Lock the king bed first. A room is built from the locked pieces.'
  if (bed === 'twin' && !locked.has(TWIN_PIECE)) return 'Lock the twin beds first, or choose the king bed.'
  if (room.view === 'entrance' && !locked.has('tv_unit')) return 'Lock the TV unit first. The entrance side is built around it.'
  return null
}

/** The pieces this room will show, in the order their pictures are sent (IMAGE 1, IMAGE 2, ...). The bed is in both views. */
export function roomPieces(room: Room, bed: RoomBed, locked: ReadonlySet<string>): string[] {
  const placed = PLACES[room.view]
    .filter(p => locked.has(p.piece) && (!p.needs || locked.has(p.needs)))
    .map(p => p.piece)
  return [bed === 'twin' ? TWIN_PIECE : BED_PIECE, ...placed]
}

/** The washroom and the door: the same in both looks, so both views show one room. */
const ENTRANCE_WALL = 'The ENTRANCE WALL, seen from inside the room, is from the BED WALL to the TV WALL: the washroom wall, a full-height translucent fluted-glass partition about 5 feet wide in a slim bronze frame, through which the washroom glows softly in warm light (its stone vanity and round mirror only soft shapes); then a stretch of plain wall about 4 feet wide; then, at the TV WALL side, the open mouth of a short ENTRY CORRIDOR about 4.5 feet wide and 8 feet deep, with no door, whose TV WALL side continues the TV WALL and at whose far end is the plain 7-foot wooden entrance door. A clear walkway about 4.5 feet wide runs between the foot of the bed and the TV WALL.'

const LOOKS: Record<Room['look'], { hotel: string; room: string; styling: string }> = {
  business: {
    hotel: 'a guest room in a premium five-star business hotel in an Indian city',
    room: 'THE ROOM: narrow and deep, 13 feet wide and 26 feet long, ceiling 9.5 feet high, flush plaster ceiling with slim recessed lights, calm warm off-white walls, fitted carpet in a muted warm grey with a very subtle texture. One short end is the ENTRANCE WALL; the other short end, the WINDOW END, is a full-height window wall with sheer white curtains and warm grey drapes and a softly blurred city skyline. The two long walls are the BED WALL and the TV WALL, facing each other.',
    styling: 'A low-pile rug in warm taupe under the bed, reaching well beyond its foot and sides; a reading lamp on each bedside table; at most one slim floor lamp by the window and one small framed abstract print; nothing else.',
  },
  resort: {
    hotel: 'a guest room in a premium five-star beach resort in India',
    room: 'THE ROOM: narrow and deep, 14 feet wide and 28 feet long, ceiling 9.5 feet high with a slow wooden ceiling fan, smooth warm-white plaster walls, a floor of large honed beige stone tiles. One short end is the ENTRANCE WALL; the other short end, the WINDOW END, is a full-width sliding glass door to a sea-view balcony with sheer white linen curtains, palm trees and the sea beyond. The two long walls are the BED WALL and the TV WALL, facing each other.',
    styling: 'A large flat woven jute rug under the bed, reaching well beyond its foot and sides; a reading lamp with a linen shade on each bedside table; one large potted palm by the glass door and one framed print in warm sand tones; nothing else.',
  },
}

const CAMERA: Record<Room['view'], string> = {
  hero: 'THE CAMERA: the hero photograph of the bed set for the cover of a furniture catalog, a two-point three-quarter view, NOT straight on and NOT down the length of the room. The photographer stands close, about 5 feet from the foot corner of the bed on the entrance side, near the TV WALL, camera low at 3 feet high, 28 mm lens, every vertical line perfectly vertical, and looks at the bed at about 35 degrees, so the bed runs diagonally from its foot corner just left of the lower centre up to the headboard on the right. TIGHT FRAMING: the bed set fills about 60 percent of the picture; the right edge of the picture is just past the far bedside table and the left edge just past the WINDOW END, so there is NO wide empty floor anywhere; the ceiling is only a thin band at the top, with no ceiling fan in the picture. The bed is sharp in every detail: the whole headboard with BOTH bedside tables fully visible against the BED WALL, the linen, cushions and throw crisp with natural soft creases. Beyond the bed on the left, the WINDOW END with its curtains and the view, softly out of focus, with any pieces placed there smaller in front of it. The washroom, the entrance door and the TV WALL are behind the photographer and not in the picture. About a fifth of the picture is floor.',
  // Owner, 4 Dec 2026 (on the first test): the bed is already the hero, so this angle stands by the bed and faces the
  // pieces in front of it; only the foot corner of the bed shows.
  entrance: 'THE CAMERA: a two-point corner view across the room, NOT straight at a wall and NOT down the length of the room. The photographer stands beside the foot of the bed, on its window side, camera 3.5 feet high, 20 mm lens, every vertical line perfectly vertical, and looks diagonally across the walkway toward the far corner where the TV WALL meets the ENTRANCE WALL, at about 45 degrees to the TV WALL. So in the picture: on the right, the TV WALL runs from the right foreground into the depth, with only its own pieces on it, large, sharp and fully visible, the TV unit straight across from the foot of the bed; just right of the centre, the open mouth of the entry corridor, and inside the corridor, further away, what stands there and the entrance door at its far end; left of the corridor mouth, the stretch of ENTRANCE WALL facing the camera at an angle, so whatever stands against it shows its whole front; at the far left, the glowing fluted-glass washroom partition. The pieces stand at different depths and on different walls: NOT in one row along one wall. The photographer stands one step past the foot of the bed, so only the foot corner of the bed shows, crisp, in the lower left corner, filling no more than a seventh of the picture, made up exactly as in its picture; its pillows, headboard and bedside tables are NOT in the picture. The WINDOW END is just beyond the right edge of the picture and does NOT appear. About a third of the picture is floor.',
}

const LIGHT: Record<Room['view'], string> = {
  hero: 'Warm golden late-afternoon sunlight from the WINDOW END rakes across the bed linen from the left and pools on the rug, the bedside lamps glow warmly, rich soft shadows under the bed: an inviting, lived-in five-star mood.',
  entrance: 'Bright soft daylight from the WINDOW END, just beyond the right edge, balanced with the warm desk lamp, warm light in the entry corridor and the glow of the washroom, soft realistic shadows: a lived-in room, not a showroom.',
}

const BEDS: Record<string, (m: SizeGroup) => string> = {
  [BED_PIECE]: m => `the king bed set (the bed with its headboard and one bedside table on each side; the mattress is ${m.w} inches wide and ${m.l} inches long), and it stands with its headboard centred against the BED WALL and its foot pointing straight at the TV WALL, made up exactly as in IMAGE 1`,
  [TWIN_PIECE]: m => `the twin bed set (two single beds with one bedside table between them; each mattress is ${m.w} inches wide and ${m.l} inches long), and it stands with its headboards centred against the BED WALL and their feet pointing straight at the TV WALL, made up exactly as in IMAGE 1`,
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
 * The entrance side names the TV wall's pieces nearest the camera first. Proved needed on paid pictures (4 Dec 2026):
 * left to the "where" words alone, the model once put the pantry at the window end and the study table by the door.
 * Since the corridor rework only the desk and the TV unit stand on the TV wall.
 */
function tvWallOrder(view: Room['view'], pieces: readonly string[]): string[] {
  if (view !== 'entrance') return []
  const names = [
    pieces.includes('study_table') && (pieces.includes('study_chair') ? 'the study table and chair' : 'the study table'),
    pieces.includes('tv_unit') && 'the TV unit',
  ].filter((n): n is string => !!n)
  return names.length > 1 ? [`Along the TV WALL, nearest the camera first: ${names.join(', then ')}.`] : []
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
    'Every piece is at its true size relative to the others and to the room; a door in this room is 84 inches high. Every wooden part of every piece keeps the wood colour of its reference image: no piece is lighter or paler than the others.',
    look.room,
    ENTRANCE_WALL,
    CAMERA[room.view],
    ...tvWallOrder(room.view, pieces),
    look.styling,
    LIGHT[room.view],
    'True-to-life materials. It must read as a real photograph, not a 3D render and not a furniture showroom. No people, no text, no logo, no watermark.',
  ].join(' ')
}

/** Ready-made changes for a room picture. Run on paid pictures (3 Dec 2026): it changed only that. */
export const ROOM_CHANGE_CHIPS = [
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
