// Hotel Catalog: the standard sizes every new picture is made at. Client-safe and pure.
//
// WHY ONE LIST THAT PEOPLE CAN EDIT (owner, 3 Dec 2026): the sizes are the owner's, but a hotel may ask for its own.
// An approver ("Lock catalog designs") changes a number on the Standard sizes screen, and every NEW picture follows
// it: the grey block model, the words sent to the picture model, the room picture lines and the catalog PDF.
// The fixed design words stay as tested; only the numbers inside them change.
//
// A picture remembers the sizes it was made at (hotel_catalog_pictures.sizes, null = DEFAULT_SIZES), so an old
// picture keeps its own sizes in the PDF and the screen marks it as made at an old size.
//
// All sizes are inches. Width x depth x height, as the owner gave them.

export type SizeField = 'w' | 'd' | 'h' | 'l' | 'seat' | 'dia' | 'top'
export type SizeGroup = Record<string, number>
export type Sizes = Record<string, SizeGroup>

const FIELD_LABELS: Record<SizeField, string> = {
  w: 'Width', d: 'Depth', h: 'Height', l: 'Length', seat: 'Seat height', dia: 'Diameter', top: 'Top height',
}

/** The screen's list, in catalog order. A group's key is the piece key it sizes. */
export const SIZE_GROUPS: readonly { key: string; label: string; fields: readonly SizeField[] }[] = [
  { key: 'bed_king', label: 'King mattress', fields: ['w', 'l'] },
  { key: 'bed_twin', label: 'Single mattress (twin beds)', fields: ['w', 'l'] },
  { key: 'bedside', label: 'Bedside table', fields: ['w', 'd', 'h'] },
  { key: 'study_table', label: 'Study table', fields: ['w', 'd', 'h'] },
  { key: 'study_chair', label: 'Study chair', fields: ['w', 'd', 'h', 'seat'] },
  { key: 'wardrobe', label: 'Wardrobe', fields: ['w', 'd', 'h'] },
  { key: 'lounge_chair', label: 'Lounge chair', fields: ['w', 'd', 'h', 'seat'] },
  { key: 'coffee_table', label: 'Coffee table', fields: ['w', 'd', 'h'] },
  { key: 'coffee_table_round', label: 'Round coffee table', fields: ['dia', 'h'] },
  { key: 'bench', label: 'Bench', fields: ['w', 'd', 'h'] },
  { key: 'luggage_rack', label: 'Luggage rack', fields: ['w', 'd', 'h'] },
  { key: 'pantry_unit', label: 'Pantry unit', fields: ['w', 'd', 'h'] },
  { key: 'tv_unit', label: 'TV unit', fields: ['w', 'd', 'h'] },
  { key: 'sofa', label: 'Sofa', fields: ['w', 'd', 'h', 'seat'] },
  // Owner, 5 Dec 2026: the built-in pieces of the Business hotel edition.
  { key: 'bedside_wall', label: 'Wall-hung bedside (Business hotel; height = the box, top = its top above the floor)', fields: ['w', 'd', 'h', 'top'] },
  { key: 'desk_tv_wall', label: 'Desk and TV wall (Business hotel; height = the back panel, top = the desk top)', fields: ['w', 'd', 'h', 'top'] },
  { key: 'entrance_wall', label: 'Entrance wall (Business hotel)', fields: ['w', 'd', 'h'] },
]

export const fieldLabel = (field: SizeField) => FIELD_LABELS[field]

/** The owner's sizes, confirmed 3 Dec 2026. Every picture made before the Standard sizes screen was made at these. */
export const DEFAULT_SIZES: Sizes = {
  bed_king: { w: 72, l: 78 },
  bed_twin: { w: 42, l: 78 },
  bedside: { w: 18, d: 18, h: 20 },
  study_table: { w: 48, d: 24, h: 30 },
  study_chair: { w: 18, d: 20, h: 33, seat: 18 },
  wardrobe: { w: 36, d: 22, h: 72 },
  lounge_chair: { w: 28, d: 30, h: 30, seat: 17 },
  coffee_table: { w: 40, d: 24, h: 18 },
  coffee_table_round: { dia: 24, h: 18 },
  bench: { w: 60, d: 18, h: 18 },
  luggage_rack: { w: 30, d: 18, h: 24 },
  pantry_unit: { w: 24, d: 22, h: 34 },
  tv_unit: { w: 48, d: 16, h: 18 },
  sofa: { w: 60, d: 32, h: 32, seat: 17 },
  // Owner, 5 Dec 2026 (his yes to the plan's starting numbers for the two walls).
  bedside_wall: { w: 20, d: 16, h: 12, top: 24 },
  desk_tv_wall: { w: 120, d: 22, h: 48, top: 30 },
  entrance_wall: { w: 84, d: 24, h: 96 },
}

/** Every number must lie in this range (inches); the block models need at least this much to draw their parts. */
export const MIN_INCHES = 12
export const MAX_INCHES = 240
/** A seat sits at least this far below the top of its back. */
const SEAT_GAP = 6

/** The groups whose sizes a piece's picture depends on. The beds carry the bedside tables beside them. */
export const groupsOf = (pieceKey: string): string[] =>
  pieceKey === 'bed_king' || pieceKey === 'bed_twin' ? [pieceKey, 'bedside'] : [pieceKey]

/**
 * What was stored, made whole: a missing group or number falls back to DEFAULT_SIZES, and an unknown key is
 * dropped. A picture row with null sizes was made at DEFAULT_SIZES.
 */
export function completeSizes(raw: unknown): Sizes {
  const given = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out: Sizes = {}
  for (const { key, fields } of SIZE_GROUPS) {
    const group = given[key] && typeof given[key] === 'object' ? (given[key] as Record<string, unknown>) : {}
    out[key] = {}
    for (const f of fields) {
      const v = group[f]
      out[key][f] = typeof v === 'number' && Number.isFinite(v) ? v : DEFAULT_SIZES[key][f]
    }
  }
  return out
}

/** The first thing wrong with sizes typed on the screen, in plain words, or null when they can be saved. */
export function sizesProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return 'The sizes could not be read.'
  const given = raw as Record<string, unknown>
  for (const { key, label, fields } of SIZE_GROUPS) {
    const group = given[key] as Record<string, unknown> | undefined
    if (!group || typeof group !== 'object') return `${label}: every size is needed.`
    for (const f of fields) {
      const v = group[f]
      if (typeof v !== 'number' || !Number.isFinite(v)) return `${label}: give the ${FIELD_LABELS[f].toLowerCase()} in inches.`
      if (v < MIN_INCHES || v > MAX_INCHES) return `${label}: the ${FIELD_LABELS[f].toLowerCase()} must be between ${MIN_INCHES} and ${MAX_INCHES} inches.`
      if (Math.round(v * 2) !== v * 2) return `${label}: use whole or half inches.`
    }
    if (fields.includes('seat') && (group.seat as number) > (group.h as number) - SEAT_GAP) {
      return `${label}: the seat height must be at least ${SEAT_GAP} inches below the full height.`
    }
    // The desk top sits below the back panel's top; a hung bedside's top sits above its box, so it clears the floor.
    if (fields.includes('top')) {
      const { top, h } = group as Record<string, number>
      if (key === 'desk_tv_wall' && top > h - SEAT_GAP) return `${label}: the top height must be at least ${SEAT_GAP} inches below the full height.`
      if (key !== 'desk_tv_wall' && top < h + SEAT_GAP) return `${label}: the top height must be at least ${SEAT_GAP} inches more than the height of the box.`
    }
  }
  return null
}

/** True when a picture made at `made` would look different if made now at `current`. */
export const madeAtOldSize = (pieceKey: string, made: Sizes, current: Sizes): boolean =>
  groupsOf(pieceKey).some(g => {
    const a = made[g], b = current[g]
    return !!a && !!b && Object.keys(b).some(f => a[f] !== b[f])
  })
