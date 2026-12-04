// Hotel Catalog: the design library the range brief is written from. Client-safe and pure.
//
// Owner, 4 Dec 2026: every collection needs its own range, "not more than 20% of the design elements" carried from an
// earlier collection; seating varies a lot, the other pieces less. He shared trend pictures of study chairs, lounge
// chairs and sofas; each family below is OUR OWN description of one way such a piece is built, so a brief adapts a
// family to its bed and never copies anyone's product. The pictures are not in this repository (it is public).
//
// A family's code is written into the brief ("Study chair [C]: ..."), so the next collection can be told which
// families are taken. A collection without brief lines was made with the plain tuned words: DEFAULT_FAMILY.

export type Family = {
  code: string
  name: string
  /** How it is built, in plain words for the writer. */
  words: string
  /** Needs metal fabrication: possible, but say so. */
  metal?: true
}

export const SEATING = ['study_chair', 'lounge_chair', 'sofa', 'bench'] as const
export type SeatingKey = (typeof SEATING)[number]

export const LIBRARY: Record<SeatingKey, readonly Family[]> = {
  study_chair: [
    { code: 'A', name: 'floating back cushion', words: 'a separate soft back cushion carried on two slim posts or stems, with open air between it and the seat; seat pad on a light frame' },
    { code: 'B', name: 'Z-frame', words: 'each side is one angled wooden member rising from the back leg to hold a curved back pad, so the side reads as a Z; no front arm post' },
    { code: 'C', name: 'upholstered tub or shell', words: 'back and sides are one continuous upholstered shell that wraps the sitter, sometimes with an open gap or a second material on the outer back; it sits on a slim wooden seat rail with four tapered legs' },
    { code: 'D', name: 'sculpted wood frame', words: 'arms, legs and back rail flow into each other as one smooth, softly rounded wooden frame with no visible joints; box seat and back cushions inside it' },
    { code: 'E', name: 'framed back panel', words: 'a square wooden frame around a flat upholstered back panel, often with a hand-hold slot in the top rail; straight legs' },
    { code: 'F', name: 'wooden barrel back', words: 'a curved wooden top rail wraps around a curved upholstered or woven cane back panel and runs down into low arms; tapered legs' },
    { code: 'G', name: 'metal frame with wood touches', words: 'a slim tubular or flat-bar metal frame with wooden arm caps or sleeves and upholstered seat and back pads', metal: true },
    { code: 'H', name: 'woven seat', words: 'a wooden frame whose seat is woven from leather straps or cord under a loose cushion, with a curved wooden back rail' },
    { code: 'I', name: 'upholstered body in a wood under-frame', words: 'the seat, back and any arms are one tailored upholstered body that sits down into a slim wooden under-frame; the frame\'s seat rail shows as a thin line below the cushion and runs into softly shaped legs' },
    { code: 'J', name: 'shell with a back opening', words: 'an armless upholstered shell whose back has a cut-out opening above the seat, or a small wooden hand-grip set into the outer back; slim tapered legs, sometimes with a metal foot cap' },
    { code: 'K', name: 'high-back host chair', words: 'a tall, slightly flared upholstered back that sweeps down into low scooped arms, with a contrast fabric or piping on the outer back; square tapered legs' },
    { code: 'L', name: 'horn crest rail', words: 'a curved wooden top rail whose ends turn up like horns, carrying a padded upholstered band across the back; a thick round seat cushion on four straight legs' },
    { code: 'M', name: 'chunky block frame', words: 'thick square-section wooden members: the arms run straight back and turn into a back rail that holds an upholstered back roll, with doubled or H-shaped back legs' },
    { code: 'N', name: 'wrap-back on a ring rail', words: 'a thick upholstered back that wraps around the sitter and rests on a thin round wooden ring rail running into slim round legs; a separate soft round seat' },
    // Owner, 4 Dec 2026 (third set of study chair pictures): the one new idea in it.
    { code: 'O', name: 'arched A-frame sides', words: 'on each side the front and back legs lean in like an A and meet under the arm, leaving an arched opening below it; the arm rail sometimes carries a wrapped leather strap; an upholstered back and seat' },
  ],
  lounge_chair: [
    { code: 'L1', name: 'open wood frame, loose cushions', words: 'an exposed wooden frame with open sides and flat wooden armrests, loose seat and back cushions' },
    { code: 'L2', name: 'woven side panels', words: 'a wooden frame whose sides and arms are filled with woven cane or wrapped cord, loose cushions' },
    { code: 'L3', name: 'tub on a wood ring', words: 'a rounded, fully upholstered tub whose back and arms are one curve, sitting on a slim wooden ring base with four tapered legs' },
    { code: 'L4', name: 'open-back tub', words: 'an upholstered tub with an open cut-out between the curved back and the seat, on a slim wooden base' },
    { code: 'L5', name: 'tub on a band', words: 'an upholstered tub sitting on a contrasting leather or upholstered base band, lifted on slim legs' },
    { code: 'L6', name: 'two-tone shell', words: 'an outer shell in leather or a darker shade wrapping an inner seat and back in a lighter or patterned fabric, on a slim sled or leg frame', metal: true },
    { code: 'L7', name: 'rolled back on wood posts', words: 'a thick rounded back roll that wraps around to the arms, held at each side by an exposed upright wooden post that runs to the floor' },
    { code: 'L8', name: 'swivel shell', words: 'a round, low, fully upholstered shell on a four-arm swivel star base', metal: true },
    { code: 'L9', name: 'high-back slim lounge', words: 'a tall, slender, fully upholstered back with gently winged sides and slim arms, on splayed tapered legs' },
    { code: 'L10', name: 'metal-frame lounge', words: 'a boxy upholstered body on a slim metal frame, or a metal frame with wooden arm sleeves and loose cushions', metal: true },
  ],
  sofa: [
    { code: 'S1', name: 'box body on a wood base rail', words: 'a square upholstered body with straight arms sitting on an exposed wooden base rail with short tapered or square legs, loose cushions' },
    { code: 'S2', name: 'mid-century splayed', words: 'a boxy body with a single long seat cushion on a thin wooden rail and splayed, angled tapered legs' },
    { code: 'S3', name: 'tufted or channel back', words: 'a fixed tight back with vertical channels or deep buttoning that wraps into the arms, one long bench seat cushion, a slim wooden base' },
    { code: 'S4', name: 'sloped arms', words: 'arms that sweep down and out from the back in one curve, loose seat cushions, tapered legs' },
    { code: 'S5', name: 'cane side panels', words: 'a visible wooden frame with woven cane panels on the outer arms, soft loose cushions and round bolsters' },
    { code: 'S6', name: 'wooden post frame', words: 'soft seat, back and arm cushions held inside an open frame of slim wooden posts and rails' },
    { code: 'S7', name: 'low platform', words: 'soft rounded cushions resting on a thick wooden slab that stands on two or four solid block legs' },
    { code: 'S8', name: 'track arms on metal legs', words: 'straight square track arms and loose box cushions on slim metal legs', metal: true },
  ],
  // The owner shared no bench pictures: general bed-end bench types.
  bench: [
    { code: 'B1', name: 'wood frame with a seat pad', words: 'a wooden frame on four straight legs with a slim apron and a fixed upholstered seat pad on top' },
    { code: 'B2', name: 'upholstered block', words: 'a fully upholstered block with crisp edges, lifted on a recessed wooden or metal plinth' },
    { code: 'B3', name: 'channel or tufted top', words: 'a thick upholstered top with vertical channels or buttoning, on slim tapered legs' },
    { code: 'B4', name: 'sled base', words: 'an upholstered top carried on two wooden sled runners, one at each end' },
    { code: 'B5', name: 'bench with a lower shelf', words: 'an upholstered top over an open wooden or cane shelf near the floor' },
    { code: 'B6', name: 'waterfall ends', words: 'a wooden top that turns down at each end into solid side panels, with a loose seat cushion on top' },
  ],
}

/**
 * A seat designed from scratch (owner, 4 Dec: the families are references, not a closed list). It never takes a
 * family, so it is always allowed; repeats of a new design are left to the 20% rule the writer is given.
 */
export const NEW_DESIGN = 'NEW'

/** What the plain tuned words (every collection before the brief, Trial 1 included) build. */
export const DEFAULT_FAMILY: Record<SeatingKey, string> = { study_chair: 'E', lounge_chair: 'L1', sofa: 'S1', bench: 'B1' }

/** The range the plain tuned words build, described by element, for the 20% comparison. */
export const DEFAULT_RANGE =
  'The plain range (made before range briefs): one wood taken from the bed, plain straight frames with square corners and slightly eased edges, straight square legs, flush drawers with a small recessed finger pull, no second material except a white marble top on the pantry unit, wardrobe and pantry on a recessed closed plinth, a study chair with a square wooden back frame around a flat upholstered panel and a hand-hold slot, a lounge chair and a sofa with exposed wooden frames, flat wooden arms or straight arms and loose piped cushions, a bench with a wooden frame and a seat pad.'

/** Which families another collection's brief took, piece by piece (its default where it has no line). */
export function familiesUsed(brief: string | null): Record<SeatingKey, string> {
  const used = { ...DEFAULT_FAMILY }
  for (const key of SEATING) {
    const code = briefCode(brief, key)
    if (code) used[key] = code
  }
  return used
}

/** The families a new brief may use for a piece: the ones no other collection took, or all of them once every one is taken. */
export function familiesFree(key: SeatingKey, others: readonly (string | null)[]): readonly Family[] {
  const taken = new Set(others.map(b => familiesUsed(b)[key]))
  const free = LIBRARY[key].filter(f => !taken.has(f.code))
  return free.length ? free : LIBRARY[key]
}

// ---- reading a brief ------------------------------------------------------------------------------------------
// A brief is plain lines: "LOOK: ...", then one line per piece ("Study chair [C]: ..."), then "SHARED: ...".
// Labels are the ones on the page (pieces.ts); a theme written before 4 Dec has no lines and stays a plain theme.

export const BRIEF_LABELS: Record<string, string> = {
  bedside: 'Bedside table', study_table: 'Study table', study_chair: 'Study chair', wardrobe: 'Wardrobe',
  lounge_chair: 'Lounge chair', coffee_table: 'Coffee table', coffee_table_round: 'Round coffee table', bench: 'Bench',
  luggage_rack: 'Luggage rack', pantry_unit: 'Pantry unit', tv_unit: 'TV unit', sofa: 'Sofa',
}

const lineOf = (brief: string | null, label: string) =>
  (brief ?? '').split(/\r?\n/).map(l => l.trim())
    .map(l => new RegExp(`^${label}\\s*(?:\\[(NEW|[A-Z]\\d{0,2})\\])?\\s*:\\s*(.+)$`, 'i').exec(l))
    .find(Boolean) ?? null

/** The shared look; for a theme without lines, the whole theme. */
export function briefLook(brief: string | null): string | null {
  if (!brief?.trim()) return null
  return lineOf(brief, 'LOOK')?.[2].trim() ?? (isBrief(brief) ? null : brief.trim())
}

/** One piece's own design line, or null. */
export const briefLine = (brief: string | null, key: string): string | null =>
  BRIEF_LABELS[key] ? lineOf(brief, BRIEF_LABELS[key])?.[2].trim() ?? null : null

/** The family code a piece's line names, or null. */
export const briefCode = (brief: string | null, key: string): string | null =>
  BRIEF_LABELS[key] ? lineOf(brief, BRIEF_LABELS[key])?.[1]?.toUpperCase() ?? null : null

/** A brief has the LOOK line; anything else is a plain theme of before. */
export const isBrief = (brief: string | null) => !!brief && /^\s*LOOK\s*:/im.test(brief)

/**
 * What is wrong with a written brief, for the writer's answer. `allowed`: the families each seating piece may use.
 * Empty when it is usable.
 */
export function briefProblems(brief: string, allowed: Record<SeatingKey, readonly Family[]>): string[] {
  const problems: string[] = []
  if (!briefLook(brief)) problems.push('the LOOK line is missing')
  for (const key of Object.keys(BRIEF_LABELS)) if (!briefLine(brief, key)) problems.push(`the ${BRIEF_LABELS[key]} line is missing`)
  for (const key of SEATING) {
    const code = briefCode(brief, key)
    if (!code) problems.push(`the ${BRIEF_LABELS[key]} line names no family`)
    else if (code !== NEW_DESIGN && !allowed[key].some(f => f.code === code)) problems.push(`the ${BRIEF_LABELS[key]} repeats family ${code}`)
  }
  return problems
}
