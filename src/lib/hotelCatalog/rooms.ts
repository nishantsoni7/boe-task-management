// Hotel Catalog, step 3: the room pictures. A room picture places the LOCKED pieces of a collection in a hotel
// guest room, in one universal look (owner, 4 Dec 2026) and one of two views. Client-safe and pure.
//
// WHY LOCKED PIECES ONLY: the same piece asked for twice drifts (proved 2 Dec 2026), so a piece is approved once and
// that one picture is the reference everywhere it appears. A piece that is not locked is left out of the room.
//
// WHY THESE TWO VIEWS (owner, 4 Dec 2026): the first room pictures looked staged (every piece lined up on one wall,
// seen straight on). The room is now laid out as in 24 real 4-5 star rooms studied that day, and shot from two
// angles of that one room. The BED HERO is the featured picture and the catalog's cover: the bed set is what sells
// the room set, and it makes each collection look different. The ENTRANCE SIDE looks from the window toward the
// entrance: the owner chose its layout and view from his own pictures (4 Dec 2026, "this layouting is final").
// Every piece appears in one of the two. Both were proved on paid pictures that day.
//
// HOW THE WORDS ARE WRITTEN (learned on those pictures): the room is described once, with names for its walls, and
// every left and right is said from the camera. Our pieces are sent as pictures with no room photo: given a finished
// room photo to furnish, the model kept much of that photo's own furniture.
//
// A room picture is stored like any other picture, with the room's key in hotel_catalog_pictures.piece, so it has
// versions, "Change this" and a lock of its own without another table. The keys changed on 4 Dec 2026 (owner: start
// fresh), so the earlier bed wall and TV wall pictures no longer show; their rows are kept. They changed again the same
// day, when the Business hotel and Resort looks became one universal room: the four look keys no longer show either.

import { asSentence, BED_PIECE, type Edition } from './catalog'
import { pieceOf } from './pieces'
import { outerSize } from './sizeGuide'
import type { SizeGroup, Sizes } from './sizes'

export type RoomBed = 'king' | 'twin'
export const ROOM_BEDS: readonly RoomBed[] = ['king', 'twin']
export const TWIN_PIECE = 'bed_twin'

export type Room = {
  key: string
  label: string
  /** 'hero' features the bed set (the catalog cover); 'entrance' looks back at the TV wall and the entrance. */
  view: 'hero' | 'entrance'
}

/** In this order on the page and in the PDF. A locked bed hero is the PDF cover. */
export const ROOMS: readonly Room[] = [
  { key: 'room_hero', label: 'Bed (featured)', view: 'hero' },
  { key: 'room_entrance', label: 'Entrance side', view: 'entrance' },
]

export const roomOf = (key: unknown): Room | undefined => ROOMS.find(r => r.key === key)
/** An edition's room pictures: both views in both editions (step 4, 5 Dec 2026: the Business entrance side shows its built-in walls). */
export const roomsFor = (_edition: Edition): readonly Room[] => ROOMS

type Place = { piece: string; where: string; /** Placed only together with this piece. */ needs?: string }

/** Where each piece stands, in the order its picture is sent after the bed. */
export const PLACES: Record<Room['view'], readonly Place[]> = {
  hero: [
    { piece: 'bench', where: 'stands at the foot of the bed, parallel to it and a hand’s width from it' },
    { piece: 'sofa', where: 'stands at the WINDOW END with its back to the window, on the TV WALL half of it, facing into the room' },
    { piece: 'coffee_table', where: 'stands in front of the sofa, parallel to it and 18 inches from its seat', needs: 'sofa' },
    { piece: 'lounge_chair', where: 'stands in the corner where the WINDOW END meets the BED WALL, angled toward the room' },
    { piece: 'coffee_table_round', where: 'stands beside the lounge chair', needs: 'lounge_chair' },
  ],
  entrance: [
    { piece: 'tv_unit', where: 'stands flat against the TV WALL just beyond the study table as seen from the window, opposite the bed, under a 55-inch television (as wide as the unit) hung with its centre 45 inches above the floor, screen off and black' },
    // Owner, 4 Dec 2026 (Travis): "the study table position will be against wall"; "at the WINDOW END" once put it in front of a window.
    { piece: 'study_table', where: 'stands flat against the solid TV WALL, the first piece along that wall from the window corner, its long back edge touching the wall and running along it, in one line with the TV unit; it never stands across the room, out in the room or in front of any window' },
    { piece: 'study_chair', where: 'is pushed in at the study table, facing the TV WALL, its back toward the room, exactly the chair of its own picture', needs: 'study_table' },
    { piece: 'pantry_unit', where: 'stands against the ENTRANCE WALL between the washroom glass and the mouth of the entry corridor, facing into the room, with a small coffee machine and two cups on a tray on its top' },
    { piece: 'wardrobe', where: 'stands inside the entry corridor against its TV WALL side, its doors facing across the corridor toward the BED WALL side' },
    { piece: 'luggage_rack', where: 'stands at the room end of the entry corridor on its TV WALL side, just in front of the wardrobe, clearly visible, with a small suitcase on it' },
  ],
}

/**
 * Owner, 5 Dec 2026 (editions step 4): the Business hotel edition in the SAME room and the same two views ("this layouting
 * is final", 4 Dec): its built-in pieces take the places of the free-standing ones. The hung bedsides take the bedside
 * tables' places beside the headboard, the desk and TV wall runs along the TV WALL where the study table and the TV unit
 * stood, and the entrance wall stands inside the entry corridor where the wardrobe and the luggage rack stood.
 */
const HUNG_BEDSIDE: Place = { piece: 'bedside_wall', where: 'is this room\'s bedside: one hangs on the BED WALL on each side of the headboard, in the places of the bedside tables of IMAGE 1 (which are NOT in this room), the box 12 inches tall with its top 24 inches above the floor and open floor under it, its light glowing softly on the wall below' }

export const BUSINESS_PLACES: Record<Room['view'], readonly Place[]> = {
  hero: [
    HUNG_BEDSIDE,
    PLACES.hero.find(p => p.piece === 'lounge_chair')!,
    PLACES.hero.find(p => p.piece === 'coffee_table_round')!,
  ],
  // First entrance picture (12:02): the bed kept its free-standing bedside table here too, so the hung one is placed in
  // both views. The desk and TV wall keeps the hand of its locked picture (the desk at its left end, which from this camera
  // is the entrance end); asked for the other way round, the model kept the picture and the words read wrong.
  entrance: [
    HUNG_BEDSIDE,
    { piece: 'desk_tv_wall', where: 'is fixed along the solid TV WALL, its back panel against the wall and running along it, exactly as in its own picture: seen from the window, first its TV part, opposite the bed, with a 55-inch television hung on the back panel above the hung cabinet, its centre 45 inches above the floor, screen off and black, then the desk end with its end panel, toward the entrance; it never stands out in the room or in front of any window' },
    { piece: 'study_chair', where: 'is pushed in at the desk end of the desk and TV wall, facing the TV WALL, its back toward the room, exactly the chair of its own picture', needs: 'desk_tv_wall' },
    { piece: 'entrance_wall', where: 'is fixed inside the entry corridor against its TV WALL side, in the place of a wardrobe, its fronts facing across the corridor toward the BED WALL side: its open hanging bay and luggage bench nearest the room, then the tall safe door, then the pantry nearest the entrance door' },
  ],
}

/** The places of an edition's pieces. */
export const placesFor = (edition: Edition): Record<Room['view'], readonly Place[]> => edition === 'business' ? BUSINESS_PLACES : PLACES

/** Why this room cannot be made yet, or null. `locked` holds the key of every piece with a locked version. */
export function roomProblem(room: Room, bed: RoomBed, locked: ReadonlySet<string>, edition: Edition = 'resort'): string | null {
  if (!locked.has(BED_PIECE)) return 'Lock the king bed first. A room is built from the locked pieces.'
  if (bed === 'twin' && !locked.has(TWIN_PIECE)) return 'Lock the twin beds first, or choose the king bed.'
  if (room.view === 'entrance' && edition === 'business' && !locked.has('desk_tv_wall')) return 'Lock the desk and TV wall first. The entrance side is built around it.'
  if (room.view === 'entrance' && edition !== 'business' && !locked.has('tv_unit')) return 'Lock the TV unit first. The entrance side is built around it.'
  return null
}

/** The pieces this room will show, in the order their pictures are sent (IMAGE 1, IMAGE 2, ...). The bed is in both views. */
export function roomPieces(room: Room, bed: RoomBed, locked: ReadonlySet<string>, edition: Edition = 'resort'): string[] {
  const placed = placesFor(edition)[room.view]
    .filter(p => locked.has(p.piece) && (!p.needs || locked.has(p.needs)))
    .map(p => p.piece)
  return [bed === 'twin' ? TWIN_PIECE : BED_PIECE, ...placed]
}

/** The washroom and the door. The hero keeps its proved words (the entrance is behind its camera). */
const ENTRANCE_WALL: Record<Room['view'], string> = {
  hero: 'The ENTRANCE WALL, seen from inside the room, is from the BED WALL to the TV WALL: a full-height translucent fluted-glass partition about 4.5 feet wide in a slim bronze frame, through which the washroom glows softly in warm light (its stone vanity and round mirror only soft shapes); then the plain 7-foot wooden entrance door. A clear walkway about 4.5 feet wide runs between the foot of the bed and the TV WALL.',
  // The owner's own layout (4 Dec 2026): the pantry beside the washroom glass, the wardrobe inside a short entry corridor.
  entrance: 'The ENTRANCE WALL, opposite the WINDOW END, is from the BED WALL to the TV WALL: first a full-height translucent fluted-glass washroom partition about 5 feet wide in a slim bronze frame, through which the washroom glows softly in warm light (its stone vanity and tall mirror only soft shapes); then a short plain wall where the pantry unit stands; then, at the TV WALL end, the open mouth of a short entry corridor about 4 feet wide and 8 feet deep, with a lower ceiling, two downlights and the plain 7-foot wooden entrance door at its far end. A clear walkway about 4.5 feet wide runs between the foot of the bed and the TV WALL.',
}

// One universal room (owner, 4 Dec 2026): one picture per angle that serves a city hotel and a resort alike, because
// separate pictures per kind of hotel were hard to make and harder to place in one catalog. Nothing in it says city or
// beach: a stone floor with a rug, greenery outside the window, no ceiling fan.
const LOOK = {
  hotel: 'a guest room in a premium five-star hotel in India, styled to suit a city hotel and a resort alike',
  room: 'THE ROOM: narrow and deep, 13.5 feet wide and 27 feet long, ceiling 9.5 feet high, flush plaster ceiling with slim recessed lights, smooth warm off-white walls, a floor of large honed warm-beige stone tiles. One short end is the ENTRANCE WALL; the other short end, the WINDOW END, is a full-height window wall with sheer white curtains and warm taupe drapes, and soft out-of-focus green trees outside in daylight. The two long walls are the BED WALL and the TV WALL, facing each other.',
  styling: 'A large low-pile rug in warm taupe under the bed, reaching well beyond its foot and sides; a reading lamp with a linen shade on each bedside table; one tall potted plant by the window and one small framed abstract print in warm neutral tones; nothing else.',
}

const CAMERA: Record<Room['view'], string> = {
  hero: 'THE CAMERA: the hero photograph of the bed set for the cover of a furniture catalog, a two-point three-quarter view, NOT straight on and NOT down the length of the room. The photographer stands close, about 5 feet from the foot corner of the bed on the entrance side, near the TV WALL, camera low at 3 feet high, 28 mm lens, every vertical line perfectly vertical, and looks at the bed at about 35 degrees, so the bed runs diagonally from its foot corner just left of the lower centre up to the headboard on the right. TIGHT FRAMING: the bed set fills about 60 percent of the picture; the right edge of the picture is just past the far bedside table and the left edge just past the WINDOW END, so there is NO wide empty floor anywhere; the ceiling is only a thin band at the top, with no ceiling fan in the picture. The bed is sharp in every detail: the whole headboard with BOTH bedside tables fully visible against the BED WALL, the linen, cushions and throw crisp with natural soft creases. Beyond the bed on the left, the WINDOW END with its curtains and the view, softly out of focus, with any pieces placed there smaller in front of it. The washroom, the entrance door and the TV WALL are behind the photographer and not in the picture. About a fifth of the picture is floor.',
  // The owner's own pictures (4 Dec 2026): from the window end down the room to the entrance, the desk in front.
  // Owner, 4 Dec (Travis): "We cannot change the room setting in any way". "Only its daylight at the right edge" drew a
  // window on the TV wall with the desk in front of it, so the walls are named solid.
  entrance: 'THE CAMERA: a view along the room from the WINDOW END toward the entrance, as a guest sees the room from the window. The photographer stands at the WINDOW END, a little to the TV WALL side of the middle of the room, camera 4 feet high, 20 mm lens, every vertical line perfectly vertical, and looks along the room toward the ENTRANCE WALL. So in the picture the BED WALL is on the LEFT and the TV WALL on the RIGHT: on the left, the bed seen from its side near the headboard, its pillows at the left edge and its foot pointing right; across the back, from left to right, the glowing glass washroom, the pantry unit and the mouth of the entry corridor, with the entrance door at its far end, the wardrobe inside it on the right and the luggage rack in front of the wardrobe; on the right, the TV WALL running into the depth, seen at a steep angle along it, with everything on it standing against it: nearest the camera, at the right edge, the study table flat against the wall with its chair pushed in facing the wall, then the TV and the TV unit under it. THE ROOM IS FIXED, the same room as the hero picture seen from its window end: the window wall is the short WINDOW END behind the photographer and does NOT appear anywhere in the picture. The TV WALL on the right is a solid plastered wall along its whole length, with NO window, NO glass and NO curtains on it; the BED WALL on the left is solid too. The daylight comes from behind the camera. About a third of the picture is floor.',
}

// The Business room is the same room: only what stands where the built-in pieces go is named differently.
const BUSINESS_ENTRANCE_WALL: Record<Room['view'], string> = {
  hero: ENTRANCE_WALL.hero,
  entrance: ENTRANCE_WALL.entrance.replace('then a short plain wall where the pantry unit stands;', 'then a short plain wall;'),
}
const businessCamera = (view: Room['view'], hung: boolean): string => view === 'hero'
  ? (hung ? CAMERA.hero.replace('the whole headboard with BOTH bedside tables fully visible against the BED WALL', 'the whole headboard with BOTH wall-hung bedsides fully visible on the BED WALL, open floor under them') : CAMERA.hero)
  : CAMERA.entrance
    .replace('the glowing glass washroom, the pantry unit and the mouth of the entry corridor, with the entrance door at its far end, the wardrobe inside it on the right and the luggage rack in front of the wardrobe;', 'the glowing glass washroom, a short plain wall and the mouth of the entry corridor, with the entrance door at its far end and the entrance wall unit inside it on the right;')
    .replace('with everything on it standing against it: nearest the camera, at the right edge, the study table flat against the wall with its chair pushed in facing the wall, then the TV and the TV unit under it.', 'with the desk and TV wall fixed along it: nearest the camera, at the right edge, the hung TV cabinet with the TV above it, opposite the bed, then the desk end with its chair pushed in facing the wall.')

const LIGHT: Record<Room['view'], string> = {
  hero: 'Warm golden late-afternoon sunlight from the WINDOW END rakes across the bed linen from the left and pools on the rug, the bedside lamps glow warmly, rich soft shadows under the bed: an inviting, lived-in five-star mood.',
  // Owner, 4 Dec 2026: the same light and mood as the locked hero picture; "bright soft daylight" looked flat.
  entrance: 'Warm golden late-afternoon sunlight from the window behind the photographer rakes along the room, laying long warm patches of light across the floor, the rug and the bed linen; the bedside lamps glow warmly, the washroom glass and the corridor downlights glow softly, rich soft shadows under the bed and the furniture: an inviting, lived-in five-star mood.',
}

const BEDS: Record<string, (m: SizeGroup) => string> = {
  [BED_PIECE]: m => `the king bed set (the bed with its headboard and one bedside table on each side; the mattress is ${m.w} inches wide and ${m.l} inches long), and it stands with its headboard centred against the BED WALL and its foot pointing straight at the TV WALL, made up exactly as in IMAGE 1`,
  [TWIN_PIECE]: m => `the twin bed set (two single beds with one bedside table between them; each mattress is ${m.w} inches wide and ${m.l} inches long), and it stands with its headboards centred against the BED WALL and their feet pointing straight at the TV WALL, made up exactly as in IMAGE 1`,
}

/** The Business room's bed when the hung bedsides are placed: the bed only, its picture's bedside tables left out. */
const HUNG_BEDS: Record<string, (m: SizeGroup) => string> = {
  [BED_PIECE]: m => `the king bed (the bed with its headboard only; the mattress is ${m.w} inches wide and ${m.l} inches long; the bedside tables in IMAGE 1 are NOT in this room), and it stands with its headboard centred against the BED WALL and its foot pointing straight at the TV WALL, made up exactly as in IMAGE 1`,
  [TWIN_PIECE]: m => `the twin beds (two single beds with their headboards only; each mattress is ${m.w} inches wide and ${m.l} inches long; the bedside table in IMAGE 1 is NOT in this room), and they stand with their headboards centred against the BED WALL and their feet pointing straight at the TV WALL, made up exactly as in IMAGE 1`,
}

/** "IMAGE 3 is the study table (48 inches wide, 24 deep and 30 high) and it stands ...". */
function line(view: Room['view'], key: string, n: number, sizes: Sizes, edition: Edition, hung: boolean): string {
  if (BEDS[key]) return `IMAGE ${n} is ${(hung ? HUNG_BEDS : BEDS)[key](sizes[key])}.`
  const piece = pieceOf(key)!
  const [w, d, h] = outerSize(piece.boxes('wide', sizes))
  const where = placesFor(edition)[view].find(p => p.piece === key)!.where
  return `IMAGE ${n} is the ${piece.label.toLowerCase()} (${w} inches wide, ${d} deep and ${h} high) and it ${where}.`
}

/**
 * The entrance side names the TV wall's pieces from the window, nearest the camera first. Proved needed on paid pictures
 * (4 Dec 2026): once the TV unit "exactly opposite the foot of the bed" pushed the desk past it, toward the door; and
 * left to the "where" words alone, the model once put the pantry at the window end and the study table by the door.
 */
function tvWallOrder(view: Room['view'], pieces: readonly string[]): string[] {
  if (view !== 'entrance') return []
  if (pieces.includes('desk_tv_wall')) {
    const names = [
      'the TV part of the desk and TV wall, its television above the hung cabinet',
      `its desk end${pieces.includes('study_chair') ? ' with the study chair' : ''}`,
      pieces.includes('entrance_wall') && 'the entrance wall unit inside the entry corridor',
    ].filter((n): n is string => !!n)
    return [`Along the TV WALL, from the window and nearest the camera first: ${names.join(', then ')}.`]
  }
  const names = [
    pieces.includes('study_table') && (pieces.includes('study_chair') ? 'the study table and chair' : 'the study table'),
    pieces.includes('tv_unit') && 'the TV unit',
    pieces.includes('wardrobe') && `the wardrobe inside the entry corridor${pieces.includes('luggage_rack') ? ' with the luggage rack in front of it' : ''}`,
  ].filter((n): n is string => !!n)
  return names.length > 1 ? [`Along the TV WALL, from the window and nearest the camera first: ${names.join(', then ')}.`] : []
}

/**
 * The words for a room picture. `pieces` is roomPieces(): the pictures are sent in exactly that order.
 * `sizesOf` gives the sizes each locked piece was MADE at, so the words describe the pictures that are sent.
 */
export function roomPrompt(room: Room, pieces: readonly string[], sizesOf: (piece: string) => Sizes, edition: Edition = 'resort'): string {
  const business = edition === 'business'
  const hung = business && pieces.includes('bedside_wall')
  return [
    `Photorealistic interior photograph of ${LOOK.hotel}, as shot by a professional architectural photographer for the hotel's brochure.`,
    `Furnish the room with exactly these ${pieces.length === 1 ? 'one furniture piece' : `${pieces.length} furniture pieces`} and NO other furniture. Each reference image shows one piece on a plain studio background: take only the piece and keep it the same product, without changing its design, its proportions, its wood colour and grain, its drawer pulls or its upholstery.`,
    ...pieces.map((key, i) => line(room.view, key, i + 1, sizesOf(key), edition, hung)),
    'Every piece is at its true size relative to the others and to the room; a door in this room is 84 inches high. ONE FINISH FOR THE WHOLE SET: the bed in IMAGE 1 is the master. The wood of every piece is exactly the wood of the bed, the same colour, tone, sheen and grain, even where the reference image of a piece looks a little lighter, warmer or more orange; no piece is lighter, paler or redder than the bed. Every upholstered part of every piece (seats, backs, cushions) is exactly the colour and texture of the upholstery on the bed headboard.',
    LOOK.room,
    business ? BUSINESS_ENTRANCE_WALL[room.view] : ENTRANCE_WALL[room.view],
    business ? businessCamera(room.view, hung) : CAMERA[room.view],
    ...tvWallOrder(room.view, pieces),
    hung ? LOOK.styling.replace('on each bedside table', 'on each wall-hung bedside') : LOOK.styling,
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
