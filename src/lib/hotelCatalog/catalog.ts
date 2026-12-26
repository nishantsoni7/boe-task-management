// Hotel Catalog: the fixed words sent to the picture model, the limits, and the shapes the screens read.
// Client-safe and pure (pure imports only): the screens, the routes and the tests share it.
//
// WHY THE WORDS ARE FIXED HERE: staff never write a prompt. Every bed is asked for with the same text, the same
// camera, the same light and the same linen, so the only things that differ between two collections are the
// photographs of the real bed. That is what keeps a catalog looking like one catalog.

import { BEDSIDE_BACK, BEDSIDE_TOP, briefFabric, briefLine, briefLook, CRAFT, motifRule, WALL_HUNG } from './library'
import type { CatalogueSheet } from './master'
import type { Headboard } from './sizeGuide'
import type { Sizes } from './sizes'

export const CATALOG_BUCKET = 'hotel-catalog'
/** The piece every collection starts with. The room pieces (pieces.ts) are made from it once it is locked. */
export const BED_PIECE = 'bed_king'

/**
 * Owner, 5 Dec 2026: every bed is offered twice, each with its own catalog. A Business hotel edition (panel furniture
 * fixed to the walls, installed on site) is a collection made from a Resort collection (loose furniture) and starts
 * with a copy of its locked bed, which cannot be changed there. Since 26 Dec 2026 it can also stand alone, with a bed of
 * its own made from photographs (pairOf is then null).
 */
export type Edition = 'resort' | 'business'
export const EDITION_LABELS: Record<Edition, string> = { resort: 'Resort', business: 'Business hotel' }
/** Which catalog to send, in the words sales uses. */
export const EDITION_HINTS: Record<Edition, string> = {
  business: 'City, airport and convention hotels: built-in furniture, made to size and installed on site.',
  resort: 'Leisure and destination hotels, heritage and hill stays: free-standing furniture in natural materials.',
}
export const MAX_REFERENCES = 3
export const MAX_NAME = 80
export const MAX_INSTRUCTION = 600
/** The finish line typed for the catalog PDF. */
export const MAX_FINISH = 160
/** A collection's range brief, or a plain design theme of before (the database allows 6000). */
export const MAX_THEME = 6000
/** A reference photograph as the browser sends it (already shrunk). Under the host's 4.5 MB request ceiling. */
export const MAX_REFERENCE_BYTES = 4 * 1024 * 1024

export type CatalogPicture = {
  id: string
  /** Which piece of the room set this is (a key from PIECES), or which room picture (a key from ROOMS). */
  piece: string
  /** A room piece's locked version. The king bed's lock is on the collection (lockedPictureId). */
  locked: boolean
  kind: 'reference' | 'generated'
  parentId: string | null
  instruction: string | null
  createdAt: string
  /** A short-lived signed link, or null when signing failed. */
  url: string | null
  /** The 4K picture's download link: only on a locked version, and only once its 4K picture is made (finals.ts). */
  finalUrl: string | null
  /** Made at sizes that differ from today's standard sizes (sizes.ts): make a fresh one to follow them. */
  oldSize: boolean
}

export type CatalogCollection = {
  id: string
  name: string
  createdAt: string
  lockedPictureId: string | null
  lockedAt: string | null
  lockedByName: string | null
  /** What the bedside tables and the room pieces are designed from; null = the plain words of before 4 Dec 2026. */
  designTheme: string | null
  edition: Edition
  /** A Business hotel edition: the Resort collection it was made from; null when it stands alone. */
  pairOf: string | null
  /** What the client reads about it, once somebody has filled it in. */
  catalogue: CatalogueSheet | null
}

export type CatalogCollectionCard = CatalogCollection & {
  coverUrl: string | null
  /** The names of the pieces still without a locked picture, the king bed among them. */
  pending: string[]
  /** Room pictures locked (rooms.ts). */
  rooms: number
  /** The categories of its bed: the two editions of one bed share them. */
  categoryIds: string[]
}

/** Owner, 26 Dec 2026: the team's own names to sort the beds by (Cane, Upholstery, Wood). A bed can be in several. */
export type CatalogCategory = { id: string; name: string }
export const MAX_CATEGORIES = 30
export const MAX_CATEGORY_NAME = 40
export const cleanCategoryName = (value: string) => value.trim().replace(/\s+/g, ' ')
export function categoryNameProblem(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return 'Give the category a name.'
  if (cleanCategoryName(value).length > MAX_CATEGORY_NAME) return `Keep the name under ${MAX_CATEGORY_NAME} characters.`
  return null
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A list of ids from the browser, without repeats; null when it is not one or is too long. */
export const idList = (value: unknown, max: number): string[] | null =>
  Array.isArray(value) && value.length <= max && value.every(v => typeof v === 'string' && UUID.test(v)) ? [...new Set(value as string[])] : null

export const picturePath = (collectionId: string, pictureId: string) => `${collectionId}/${pictureId}.jpg`

/** Why a Resort collection cannot be deleted yet: said by the dialog, and by the route when the list was old. */
export const HAS_BUSINESS = 'This collection has a Business hotel edition. Delete the Business hotel edition first.'

export function nameProblem(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return 'Give the collection a name.'
  if (value.trim().length > MAX_NAME) return `Keep the name under ${MAX_NAME} characters.`
  return null
}

/** A typed design theme: empty clears it. */
export function themeProblem(value: unknown): string | null {
  if (typeof value !== 'string') return 'The theme could not be read.'
  if (value.trim().length > MAX_THEME) return `Keep the theme under ${MAX_THEME} characters.`
  return null
}

export function instructionProblem(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return 'Say what should change.'
  if (value.trim().length > MAX_INSTRUCTION) return `Keep the change under ${MAX_INSTRUCTION} characters.`
  return null
}

/** Ready-made changes for the "Change this" box. They fill the box; the person can still edit the words. */
export const CHANGE_CHIPS = [
  'Remove the brass lines.',
  'Make the headboard 6 inches taller.',
  'Make the base a closed plinth that reaches the floor.',
  'Change the upholstery to plain beige fabric.',
  'Make the wood one shade darker.',
] as const

/**
 * The same for a room piece, which has no headboard, linen or bedside tables of its own. Only changes that are
 * plain to see: "Make the legs thicker." came back as a near copy when tested (3 Dec 2026).
 */
export const PIECE_CHANGE_CHIPS = [
  'Remove the metal lines.',
  'Make the wood one shade darker.',
] as const

/** Only on a seat: for a picture made before the bed's fabric was changed. */
export const SEAT_CHANGE_CHIPS = [
  'Make the fabric exactly match the bed\'s upholstery, or its runner and cushions if the bed is all wood.',
  ...PIECE_CHANGE_CHIPS,
] as const

/**
 * Owner, 23 Dec 2026 (Amber: charcoal runner, sage green bench): the locked bed decides the fabric of the whole room.
 * 24 Dec 2026 (Saffron): these words alone name no colour, so a sofa took the colour of the marble in the brief and a
 * chair that of the bedding in the factory photograph. A seat now gets the fabric in words too (pieces.ts seatFabric).
 */
export const FABRIC_FROM_BED =
  'the fabric of the bed set in IMAGE 1, its exact colour, material and weave: the upholstery of the bed where the bed is upholstered, or, where the bed is all wood, the fabric of the runner and the lumbar cushions on it (never the white linen)'

export const SHOT =
  'Seamless off-white studio background, soft diffused light from the upper left, soft natural contact shadow on the floor, three-quarter view from a standing photographer at eye level, real camera perspective with natural converging lines, 50 mm lens. It must read as a real photograph taken in a studio, not a 3D render: true fabric weave, slight natural creases in the linen, fine open wood pores, soft light falloff across the floor. Nothing else in the picture: no lamps, no rug, no plants, no props, no people, no text, no logo, no watermark. Photorealistic, natural colours, the whole product sharp and fully inside the frame.'

/**
 * The first picture of a collection's bed. The images sent with it are the photographs of the real bed, in order,
 * and then the size guide LAST.
 *
 * With a design theme the bedside tables are designed from it, not the plain cube every collection got before
 * 4 Dec 2026 (owner: each collection needs its own range). Without one the words are exactly the tested ones.
 */
export function bedPrompt(referenceCount: number, headboard: Headboard, sizes: Sizes, brief: string | null = null): string {
  const { bed_king: m, bedside: b } = sizes
  // A range brief gives its shared look and the bedside table's own line; a plain theme of before is used whole.
  const own = briefLine(brief, 'bedside')
  const fabric = briefFabric(brief)
  const theme = [briefLook(brief), own && `The bedside table: ${own}`].filter(Boolean).join(' ') || null
  // Owner, 4 Dec 2026: a wall-hung bedside is allowed when its own line says so; every other one stands on the floor.
  // shortcut: the grey block model still draws a floor-standing box; change bedKingBoxes if the model follows it.
  const hung = !!own && WALL_HUNG.test(own)
  const photos = referenceCount === 1
    ? 'IMAGE 1 is a factory photograph'
    : `IMAGES 1 to ${referenceCount} are factory photographs`
  const guide = referenceCount + 1
  return [
    'Create a professional studio catalogue photograph of ONE king-size hotel bed set.',
    `${photos} of the real bed: reproduce exactly this bed as it is built, with its headboard design, its base, its wood colour and grain, its upholstery and every material. Do not redesign it and do not add carving, mouldings, metal legs, handles or decoration that the photographs do not show.`,
    'Take ONLY the bed from the photographs: ignore the factory floor, the walls, people, tools, packing material, other furniture and any logo or watermark on them.',
    `IMAGE ${guide} is a grey block model that gives the true proportions, the layout and the camera angle: match its overall width, depth and height relationships. It shows outer sizes only, not the design. Do not show any grey blocks.`,
    headboard === 'wide'
      ? 'The headboard is much wider than the mattress and extends past it on both sides, behind the bedside tables.'
      : 'The headboard is only as wide as the bed, and the bedside tables stand beside it.',
    `Complete the set as follows: a king mattress (${m.w} inches wide, ${m.l} inches long, 10 inches thick) on the bed, made up with crisp white hotel linen, two white pillows, ${fabric ? 'two lumbar cushions and a runner across the foot, all three in the COLLECTION FABRIC below' : 'two terracotta lumbar cushions and a terracotta runner across the foot'}; one bedside table on EACH side of the bed, ${hung ? 'hung on the wall beside the bed with open floor under it (no legs, not standing on the floor)' : 'standing on the floor (not floating, not attached)'}, each ${theme
      ? `${hung ? `${b.w} inches wide and ${b.d} inches deep, its top ${b.h} inches above the floor` : `${b.w} inches wide, ${b.d} inches deep and ${b.h} inches high`}, with one drawer over an open niche or shelf, or two drawers, designed from the COLLECTION THEME below and not a plain cube: its drawers, materials, top, base or legs, edges and pull follow the theme, so it is plainly of the same family as this bed. A bedside table is never upholstered. ${BEDSIDE_TOP}${hung ? '' : ` ${BEDSIDE_BACK}`}${own ? `${motifRule(own) ? ` ${motifRule(own)}` : ''} ${CRAFT}` : ''}`
      : `a simple cube ${b.w} inches wide, ${b.d} inches deep and ${b.h} inches high in the same wood and finish as the bed, with one flush drawer at the top that has a small recessed finger pull, and an open niche below.`} The top of each bedside table is level with or slightly below the top of the mattress.`,
    fabric ? `COLLECTION FABRIC (for the lumbar cushions and the runner only; the bed itself is copied from the photographs): ${fabric}` : '',
    theme ? `COLLECTION THEME (for the bedside tables only; the bed itself is copied from the photographs): ${theme}` : '',
    SHOT,
  ].filter(Boolean).join(' ')
}

/**
 * "Change this": the current picture is IMAGE 1, and IMAGE 2 (when there is one) is for the true colour only: a
 * photograph of the real bed for the king bed, the locked bed picture for a room piece.
 *
 * `roomPiece` is the piece's name in lower case ("study table"). Without it the words are the king bed's, exactly
 * as they were tested.
 */
/** The person's words as one sentence: spaces tidied, a full stop added when there is none. */
export function asSentence(instruction: string): string {
  const words = instruction.trim().replace(/\s+/g, ' ')
  return /[.!?]$/.test(words) ? words : `${words}.`
}

/** Shown as the "change asked for" of a Business bed picture with the wall-hung bedsides. */
export const HUNG_BED_INSTRUCTION = 'Shown with the wall-hung bedsides of the Business hotel edition'

/**
 * The bed picture a Business collection's pieces and rooms are made from: the locked one, or, when that shows the wall-hung
 * bedsides (or was changed from one that does), the bed as it was before them.
 */
export function plainBedId(beds: readonly { id: string; parent_id: string | null; instruction: string | null }[], lockedId: string): string {
  const byId = new Map(beds.map(b => [b.id, b]))
  for (let bed = byId.get(lockedId); bed?.parent_id; bed = byId.get(bed.parent_id)) {
    if (bed.instruction === HUNG_BED_INSTRUCTION) return bed.parent_id
  }
  return lockedId
}

/**
 * Owner, 5 Dec 2026: the Business hotel edition keeps the Resort bed, but its catalog page must not show bedside tables
 * standing on the floor. IMAGE 1 is the bed as copied from the Resort edition, IMAGE 2 the locked wall-hung bedside.
 * The first picture (15:59) turned to a straight front view, so the camera is named first and last, and the bedside
 * hangs on the plane of the headboard as seen in IMAGE 1, not on a flat backdrop facing the camera.
 */
export function hungBedPrompt(sizes: Sizes): string {
  const { w, d, h, top } = sizes.bedside_wall
  return [
    'IMAGE 1 is a finished studio catalogue photograph of a king-size hotel bed set, seen in a three-quarter view.',
    'THE CAMERA DOES NOT MOVE: the same three-quarter view from the same side and the same height as IMAGE 1, the bed turned at exactly the same angle, the same size and place in the frame. Never turn it to a straight front view.',
    'Keep IMAGE 1 exactly as it is: the same bed, headboard, base, linen, pillows and cushions, the same wood colour and grain, the upholstery, the framing, the lighting and the off-white studio background. Change nothing else.',
    `Change ONLY the bedside tables: remove the two bedside tables that stand on the floor and, in their places, one on EACH side of the headboard, put the wall-hung bedside table of IMAGE 2, copied part for part (its box, drawer, niche, pull, edges, wood and the light strip under it), ${w} inches wide, ${d} inches deep and ${h} inches tall, fixed to the wall the headboard stands against (in the same plane as the back of the headboard, seen at the same angle as the headboard in IMAGE 1), its top ${top} inches above the floor, with open floor under it: no legs, nothing stands on the floor beside the bed. Both hang at the same height, level with each other.`,
    'IMAGE 2 is for the bedside table only: ignore its wall, its floor and its camera angle.',
    'The result is IMAGE 1, from the same three-quarter camera, with only the bedside tables changed.',
    'No props, no people, no text, no logo, no watermark. Photorealistic, natural colours.',
  ].join(' ')
}

/** Shown as the "change asked for" of a mirrored picture. */
export const MIRROR_INSTRUCTION = 'Mirrored to face the other way'

/** Shown as the "change asked for" of a bed picture whose bedside tables were made again from the brief. */
export const BEDSIDES_INSTRUCTION = 'New bedside tables from the design brief'

/**
 * Owner, 19 Dec 2026: "first we have to lock bed and bedside". A bed made before its brief keeps plain bedside tables,
 * and the bedside shown alone copies the bed picture (pieces.ts BEDSIDE_COPY). This gives IMAGE 1 the bedside tables of
 * the brief and changes nothing else. Built like hungBedPrompt (the camera named first and last); its "Change ONLY"
 * line is the sentence typed into "Change this" on Fern, 19 Dec, which kept the bed and replaced both tables.
 * 24 Dec 2026 (Saffron): no factory photograph goes with it (its orange bedding replaced the white linen), and the view is
 * not named, since a bed pictured from the front was turned.
 */
export function bedsidesPrompt(sizes: Sizes, own: string): string {
  const { w, d, h } = sizes.bedside
  const hung = WALL_HUNG.test(own)
  return [
    'IMAGE 1 is a finished studio catalogue photograph of a king-size hotel bed set.',
    'THE CAMERA DOES NOT MOVE: the same view from the same side and the same height as IMAGE 1, the bed turned at exactly the same angle, the same size and place in the frame. A bed seen straight from the front stays straight from the front; a bed seen at an angle stays at that angle.',
    'Keep IMAGE 1 exactly as it is: the same bed, headboard, base, linen, pillows and cushions, the same wood colour and grain, the upholstery, the framing, the lighting and the off-white studio background. Change nothing else.',
    `Change ONLY the two bedside tables: replace both with the design below, the same on each side, in the same places, ${hung ? `hung on the wall beside the bed with open floor under them (no legs, not standing on the floor), each ${w} inches wide and ${d} inches deep, its top ${h} inches above the floor` : `standing on the floor (not floating, not attached), each ${w} inches wide, ${d} inches deep and ${h} inches high`}, in the wood colour, grain and finish of the bed. The top of each bedside table is level with or slightly below the top of the mattress. A bedside table is never upholstered. ${BEDSIDE_TOP}${hung ? '' : ` ${BEDSIDE_BACK}`}${motifRule(own) ? ` ${motifRule(own)}` : ''}`,
    `THE BEDSIDE TABLE: ${own}`,
    // Cabana, 19 Dec 2026: the first press stood a vase and a plant on the new tables ("No props" alone was not enough).
    'Nothing stands on or in either bedside table: no vase, plant, flowers, lamp, book or any other object. Their tops and niches are empty.',
    'The result is IMAGE 1, from the same camera, with only the bedside tables changed: the same bed, the same white linen, the same cushions and runner.',
    'It must be furniture a factory can build in solid wood and veneered plywood. No props, no people, no text, no logo, no watermark. Photorealistic, natural colours.',
  ].join(' ')
}

/** A change that is about the fabric: the picture's own upholstery is then not in the list of things to keep. */
const FABRIC_CHANGE = /\b(fabrics?|upholster\w*|cloth|runners?|cushions?)\b/i

/** `fabric`: the FABRIC line of the brief, for a seat only. */
export function changePrompt(instruction: string, hasReference: boolean, roomPiece?: string, fabric: string | null = null): string {
  const change = asSentence(instruction)
  if (roomPiece) {
    const aboutFabric = FABRIC_CHANGE.test(change)
    return [
      `IMAGE 1 is the current studio photograph of a hotel ${roomPiece}.`,
      `Make ONLY this change to it: ${change}`,
      `Keep everything else exactly as it is in IMAGE 1: the design, the proportions, the wood colour and grain, ${aboutFabric ? '' : 'the upholstery, '}the camera angle, the framing, the lighting, the shadow and the off-white studio background.`,
      !hasReference ? ''
        : aboutFabric
          ? `IMAGE 2 is the bed of the same collection. Where the change asks to match the bed, its runner or its cushions, copy that fabric from IMAGE 2: the same colour, no lighter, darker, redder or yellower, and the same weave.${fabric ? ` That fabric is: ${asSentence(fabric)}` : ''} Do not add the bed to the picture.`
          : 'IMAGE 2 is the bed of the same collection, for the true wood colour and materials only; do not add the bed to the picture.',
      'The result must be furniture a factory can build in solid wood and veneered plywood. No props, no people, no text, no logo, no watermark. Photorealistic, natural colours.',
    ].filter(Boolean).join(' ')
  }
  return [
    'IMAGE 1 is the current studio photograph of a king-size hotel bed set.',
    `Make ONLY this change to it: ${change}`,
    'Keep everything else exactly as it is in IMAGE 1: the design, the proportions, the wood colour and grain, the upholstery, the linen, the bedside tables, the camera angle, the framing, the lighting, the shadow and the off-white studio background.',
    hasReference
      ? 'IMAGE 2 is a factory photograph of the real bed, for the true wood colour and materials only; do not copy its surroundings or its camera angle.'
      : '',
    'The result must be furniture a factory can build in solid wood and veneered plywood. No props, no people, no text, no logo, no watermark. Photorealistic, natural colours.',
  ].filter(Boolean).join(' ')
}
