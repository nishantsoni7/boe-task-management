// Resize table (owner, 28 Dec 2026): a client's small single-pedestal table is wanted much longer. The line's size decides
// the base: up to 36 in one pedestal, above 36 and up to 42 the person chooses, above 42 always two, and two are always
// joined at the bottom, except cast iron bases, which always stand on their own (owner, 28 Dec 2026). The words go into Change it's box, where they can be read and edited before paying.

import { guideSvg, pieceCamera, type Box } from '@/lib/hotelCatalog/sizeGuide'
import { sizeToInches, type DimensionUnit } from './math'

/** The one camera of every table picture (owner, 29 Dec 2026). Mirrored, so the LEFT end of the table is the one seen. */
export function tableCameraSvg(boxes: readonly Box[], width = 1024, height = 768): string {
  return guideSvg(boxes, { ...pieceCamera(boxes), yaw: 20, pitch: 16 }, width, height)
    .replace(/(<svg[^>]*>)([\s\S]*)<\/svg>/, (_, open: string, body: string) => `${open}<g transform="translate(${width} 0) scale(-1 1)">${body}</g></svg>`)
}

export type TableSize = { length: number; width: number; height: number | null; bases: readonly (1 | 2)[]; castIron: boolean }

/** The table's size in inches and the base counts allowed for it; null when this is not a table with a length and a width. */
export function tableSize(name: string, sizeText: string, unit: DimensionUnit, material = ''): TableSize | null {
  // shortcut: round tops are left alone (they keep one pedestal); add a rule when a large round one needs two.
  if (!/\btables?\b/i.test(name) || /\b(dia|diameter)\b|ø/i.test(sizeText)) return null
  const converted = sizeToInches(sizeText)
  const parts = (converted ?? sizeText.replace(/\([^)]*\)/g, ' ').replace(/["”]|\bin(ch(es)?)?\b|\bcm\b/gi, ''))
    .split(/[x×*]/i).map(p => Number(p.trim()))
  if (parts.length < 2 || parts.length > 3 || parts.some(n => !(n > 0))) return null
  // sizeToInches has already converted a size that names its own unit; a bare number on a cm quotation has not been.
  const k = !converted && (/\bcm\b/i.test(sizeText) || (unit === 'cm' && !/["”]|\bin/i.test(sizeText))) ? 1 / 2.54 : 1
  const [a, b, h] = parts.map(n => Math.round(n * k * 2) / 2)
  const length = Math.max(a, b), width = Math.min(a, b)
  if (length === width && /\bround\b/i.test(name)) return null
  return { length, width, height: h ?? null, bases: length <= 36 ? [1] : length <= 42 ? [1, 2] : [2], castIron: /cast[\s-]*iron/i.test(material) }
}

/** 'same' keeps a table's own legs or frame; the others are pedestals, under the length rule (`bases`). The person picks
 * legs or pedestals, wood or metal, and the plate's ends: left to the model, it added legs to frame tables, put metal under
 * wood, and made round and square plates all one shape (28 Dec 2026). */
export type TableChoice = 'same' | 1 | 'round' | 'square' | 'wood' | 'iron'

export const tableChoices = (t: TableSize): TableChoice[] => ['same', ...t.bases.flatMap((n): TableChoice[] => n === 1 ? [1] : t.castIron ? ['iron'] : ['round', 'square', 'wood', 'iron'])]

export function tableInstruction(t: TableSize, bases: TableChoice): string {
  const size = `Resize the table to ${t.length} in long x ${t.width} in wide${t.height ? `, ${t.height} in high` : ''}, with a ${t.length === t.width ? 'square' : 'rectangular'} top.`
  const tail = 'Three-quarter view. No measurements or lines.'
  if (bases === 'same') return `${size} Keep exactly the same base as the original, only sized to suit the new top. Add and remove no parts. ${tail}`
  if (bases === 1) return `${size} Replace the base with ONE central pedestal of the same column design. Its floor plate or foot keeps the original material and style. No other legs. ${tail}`
  // The owner found thicker columns far too heavy (28 Dec): each column copies the original's, a little thicker only on a deep top.
  // Always two, never four, unless the person types it (owner, 28 Dec).
  // Without the share, a 42 x 30 top came back as a narrow plank over heavy columns (owner, 28 Dec).
  const depth = `The top is deep: its depth is ${Math.round(t.width / t.length * 100)}% of its length.`
  const pedestals = `${size} ${depth} If it has one central pedestal, replace it with only TWO copies of that column, one near each end, same shape, ${t.width > 36 ? 'a little thicker' : 'no wider'}.`
  if (bases === 'iron') return `${pedestals} Two separate cast iron bases, not joined: no bar or plate between them. Camera faces the long edge, never the end.`
  const floor = bases === 'wood' ? 'a wooden floor rail' : `a ${bases === 'round' ? 'round-ended' : 'square-cornered'} metal plate`
  return `${pedestals} Join them into ONE base with ${floor}. Camera faces the long edge, never the end.`
}

const GUIDE = 'IMAGE 2 is a plain grey model of the wanted table. Take from it the camera angle, the shape of the top, where the two pedestals stand and how far the base reaches, not the camera of IMAGE 1. Its grey cylinders show position only: take each pedestal\'s width, taper and number of grooves from IMAGE 1. Exactly two pedestals, never four. Each pedestal is an exact copy of the one in IMAGE 1, with the same shape, grooves and colours: add no part or trim it does not have, and never repeat a bottom ring at the top. The table top keeps the plain edge and surface of IMAGE 1.'
const METAL = 'The base is ONE flat metal plate under both pedestals, same colour, edge and top profile as the plate in IMAGE 1, about half as deep as the table top and reaching beyond both pedestals.'
const ROUND = 'Its two short ends are fully rounded half circles, a capsule shape.'
const SQUARE = 'It is a long rectangle with the same corners as the plate in IMAGE 1, never rounded ends.'
const WOOD = 'The base is all WOOD, the same wood and finish as the pedestals: NO metal, NO plate and NO long flat board. Each pedestal stands on its own short wooden foot, and one narrow wooden rail at floor level joins the two feet, with open floor in front of and behind the rail.'
const IRON = 'The bases are cast iron and stand on their own: each pedestal has its own complete foot, exactly as in IMAGE 1. NOTHING joins them: no bar, rail, stretcher or plate, only open floor between the two, and the two feet do not touch.'
const isIron = (instruction: string) => /separate cast iron bases/i.test(instruction)
const isWood = (instruction: string) => /wooden floor rail/i.test(instruction)
const isRound = (instruction: string) => /round-ended metal plate/i.test(instruction)

// Without this a straight-front original stayed straight-front (paid test, 29 Dec 2026).
const TURN = 'TURN THE TABLE: this is a new photograph from the camera of IMAGE 2, never the view of IMAGE 1. Even if IMAGE 1 is seen straight from the front, the finished picture is a three-quarter view: the LEFT short end is nearer and visible, the front long edge climbs towards the right, and the left base stands lower in the picture than the right base.'

/** Goes with the grey model below, so only on two pedestals: the owner's base rules (28 Dec 2026) do not fit in the box. */
export const tableGuidePrompt = (instruction: string): string =>
  `${GUIDE} ${isIron(instruction) ? IRON : isWood(instruction) ? WOOD : `${METAL} ${isRound(instruction) ? ROUND : SQUARE}`} Take material and colour from IMAGE 1 only, and never show grey blocks. ${TURN}`

/**
 * IMAGE 2 of a two-base resize: words alone kept photographing a 60 in table from its end (owner, 28 Dec 2026), so the
 * camera and the proportions are shown, as Clean up does. Read from the instruction; null for any other change.
 */
export function tableGuideSvg(instruction: string): string | null {
  const m = /Resize the table to ([\d.]+) in long x ([\d.]+) in wide(?:, ([\d.]+) in high)?/.exec(instruction)
  if (!m || !/\bTWO\b/.test(instruction)) return null
  const l = Number(m[1]), w = Number(m[2]), h = Number(m[3] ?? 30), c = Math.min(w / 4, w > 36 ? 8.5 : 7)
  const column = (at: number): Box => [l * at - c / 2, w / 2 - c / 2, 2, c, c, h - 4, !/square-cornered/.test(instruction) || undefined]
  const d = Math.max(c * 1.4, w * 0.5) // the base plate: a thin strip came back as a thin strip (owner, 28 Dec)
  // Wood: a foot under each column and a thin rail, so that no board is asked for. Metal: one deep plate.
  const foot = Math.min(w * 0.45, l * 0.3)
  const floor: Box[] = isIron(instruction)
    ? [0.18, 0.82].map((at): Box => [l * at - foot / 2, (w - foot) / 2, 0, foot, foot, 1.5, true])
    : isWood(instruction)
    ? [[l * 0.18 - c * 0.7, (w - d) / 2, 0, c * 1.4, d, 2], [l * 0.18 + c * 0.7, w / 2 - c * 0.2, 0, l * 0.64 - c * 1.4, c * 0.4, 1.5], [l * 0.82 - c * 0.7, (w - d) / 2, 0, c * 1.4, d, 2]]
    : isRound(instruction)
      ? [[l * 0.1, (w - d) / 2, 0, d, d, 1.5, true], [l * 0.1 + d / 2, (w - d) / 2, 0, l * 0.8 - d, d, 1.5], [l * 0.9 - d, (w - d) / 2, 0, d, d, 1.5, true]]
      : [[l * 0.1, (w - d) / 2, 0, l * 0.8, d, 1.5]]
  const boxes: Box[] = [...floor, column(0.18), column(0.82), [0, 0, h - 2, l, w, 2]]
  return tableCameraSvg(boxes)
}
